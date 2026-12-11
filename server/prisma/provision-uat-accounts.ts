import bcrypt from "bcryptjs";
import { Client } from "pg";

const confirmation = "create-uat-requester-b";

const oldRequesterEmail = "lab5-requester@example.test";
const oldReviewerEmail = "lab5-reviewer@example.test";

const requesterAEmail = "requester-a@example.test";
const requesterBEmail = "requester-b@example.test";
const reviewerEmail = "reviewer@example.test";

async function main() {
    const databaseUrl = process.env.DATABASE_URL;
    const requesterAPassword = process.env.REQUESTER_A_PASSWORD;
    const requesterBPassword = process.env.REQUESTER_B_PASSWORD;
    const reviewerPassword = process.env.REVIEWER_PASSWORD;

    const validPassword = (value: string | undefined): value is string =>
        typeof value === "string" &&
        value.length >= 16 &&
        Buffer.byteLength(value, "utf8") <= 72;

    const passwords = [
        requesterAPassword,
        requesterBPassword,
        reviewerPassword,
    ];

    if (
        !databaseUrl ||
        process.env.UAT_ACCOUNT_CONFIRMATION !== confirmation ||
        !validPassword(requesterAPassword) ||
        !validPassword(requesterBPassword) ||
        !validPassword(reviewerPassword) ||
        new Set(passwords).size !== 3
    ) {
        throw new Error("Invalid UAT account configuration.");
    }

    const client = new Client({ connectionString: databaseUrl });
    let connected = false;
    let transaction = false;

    try {
        await client.connect();
        connected = true;
                const dbUrl = new URL(databaseUrl);

        if (
            !["postgres:", "postgresql:"].includes(dbUrl.protocol) ||
            decodeURIComponent(dbUrl.username) !== "workflow_runtime" ||
            dbUrl.pathname !== "/workflow" ||
            dbUrl.searchParams.get("host") !==
                "/cloudsql/cpe334-workflow-approval-2026:asia-southeast1:workflow-db" ||
            dbUrl.searchParams.get("schema") !== "public"
        ) {
            throw new Error("Unexpected database connection configuration.");
        }

        const identity = await client.query(
            "SELECT current_user AS role, current_database() AS database",
        );

        if (
            identity.rows[0].role !== "workflow_runtime" ||
            identity.rows[0].database !== "workflow"
        ) {
            throw new Error("Unexpected database identity.");
        }
        await client.query("BEGIN");
        transaction = true;

        const existing = await client.query<{
            id: number;
            email: string;
            role: string;
        }>(
            `SELECT "id", "email", "role"
       FROM public."User"
       WHERE "email" = ANY($1::text[])
       ORDER BY "id"
       FOR UPDATE`,
            [[oldRequesterEmail, oldReviewerEmail]],
        );

        const requester = existing.rows.find(
            (user) =>
                user.email === oldRequesterEmail &&
                user.role === "REQUESTER" &&
                user.id === 1,
        );

        const reviewer = existing.rows.find(
            (user) =>
                user.email === oldReviewerEmail &&
                user.role === "REVIEWER" &&
                user.id === 2,
        );

        if (existing.rows.length !== 2 || !requester || !reviewer) {
            throw new Error("Existing account verification failed.");
        }

        const targets = await client.query(
            `SELECT "email"
       FROM public."User"
       WHERE "email" = ANY($1::text[])`,
            [[requesterAEmail, requesterBEmail, reviewerEmail]],
        );

        if (targets.rows.length !== 0) {
            throw new Error("A target email address already exists.");
        }

        const [requesterAHash, requesterBHash, reviewerHash] =
            await Promise.all([
                bcrypt.hash(requesterAPassword, 12),
                bcrypt.hash(requesterBPassword, 12),
                bcrypt.hash(reviewerPassword, 12),
            ]);

        const requesterUpdate = await client.query(
            `UPDATE public."User"
   SET "email" = $1, "passwordHash" = $2
   WHERE "id" = $3 AND "role" = 'REQUESTER'`,
            [requesterAEmail, requesterAHash, requester.id],
        );

        if (requesterUpdate.rowCount !== 1) {
            throw new Error("Requester A update failed.");
        }

        const reviewerUpdate = await client.query(
            `UPDATE public."User"
   SET "email" = $1, "passwordHash" = $2
   WHERE "id" = $3 AND "role" = 'REVIEWER'`,
            [reviewerEmail, reviewerHash, reviewer.id],
        );

        if (reviewerUpdate.rowCount !== 1) {
            throw new Error("Reviewer update failed.");
        }

        const requesterBInsert = await client.query<{ id: number }>(
            `INSERT INTO public."User"
   ("email", "passwordHash", "role")
   VALUES ($1, $2, 'REQUESTER')
   RETURNING "id"`,
            [requesterBEmail, requesterBHash],
        );

        if (
            requesterBInsert.rowCount !== 1 ||
            !requesterBInsert.rows[0] ||
            requesterBInsert.rows[0].id === requester.id ||
            requesterBInsert.rows[0].id === reviewer.id
        ) {
            throw new Error("Requester B insert verification failed.");
        }

        const verification = await client.query<{
            id: number;
            email: string;
            role: string;
            passwordHash: string;
        }>(
            `SELECT "id", "email", "role", "passwordHash"
       FROM public."User"
       WHERE "email" = ANY($1::text[])
       ORDER BY "id"`,
            [[requesterAEmail, requesterBEmail, reviewerEmail]],
        );

        const verifiedRequesterA = verification.rows.find(
            (u) => u.email === requesterAEmail,
        );

        const verifiedRequesterB = verification.rows.find(
            (u) => u.email === requesterBEmail,
        );

        const verifiedReviewer = verification.rows.find(
            (u) => u.email === reviewerEmail,
        );

        const passwordsMatch =
            verifiedRequesterA &&
            verifiedRequesterB &&
            verifiedReviewer &&
            (await bcrypt.compare(
                requesterAPassword,
                verifiedRequesterA.passwordHash,
            )) &&
            (await bcrypt.compare(
                requesterBPassword,
                verifiedRequesterB.passwordHash,
            )) &&
            (await bcrypt.compare(
                reviewerPassword,
                verifiedReviewer.passwordHash,
            ));

        if (!passwordsMatch) {
            throw new Error("Password verification failed.");
        }

        if (
            verification.rows.length !== 3 ||
            !verification.rows.some(
                (u) =>
                    u.id === requester.id &&
                    u.email === requesterAEmail &&
                    u.role === "REQUESTER" &&
                    bcrypt.getRounds(u.passwordHash) === 12,
            ) ||
            !verification.rows.some(
                (u) =>
                    u.id === reviewer.id &&
                    u.email === reviewerEmail &&
                    u.role === "REVIEWER" &&
                    bcrypt.getRounds(u.passwordHash) === 12,
            ) ||
            !verification.rows.some(
                (u) =>
                    u.id === requesterBInsert.rows[0].id &&
                    u.email === requesterBEmail &&
                    u.role === "REQUESTER" &&
                    bcrypt.getRounds(u.passwordHash) === 12,
            )
        ) {
            throw new Error("Final account verification failed.");
        }

        await client.query("COMMIT");
        transaction = false;

        console.log(
            "UAT accounts created successfully. Existing IDs and roles were preserved.",
        );
    } finally {
        if (transaction) {
            await client.query("ROLLBACK").catch(() => undefined);
        }

        if (connected) {
            await client.end();
        }
    }
}

main().catch(() => {
    console.error(
        "UAT account provisioning failed. No partial transaction was committed.",
    );
    process.exitCode = 1;
});
