
import bcrypt from "bcryptjs";
import { Client } from "pg";

const confirmation = "create-uat-requester-b";

const oldRequesterEmail = "lab5-requester@example.test";
const oldReviewerEmail = "lab5-reviewer@example.test";

const requesterAEmail = "requester-a@example.test";
const requesterBEmail = "requester-b@example.test";
const reviewerEmail = "reviewer@example.test";

const expectedDatabaseUser = "workflow_uat_provisioner";
const expectedDatabaseName = "workflow";
const expectedDatabaseHost =
    "/cloudsql/cpe334-workflow-approval-2026:asia-southeast1:workflow-db";
const expectedSchema = "public";

let currentStage = "configuration_validation";
let transactionStarted = false;
let transactionRolledBack = false;

async function main() {
    const databaseUrl = process.env.DATABASE_URL;
    const requesterAPassword = process.env.REQUESTER_A_PASSWORD;
    const requesterBPassword = process.env.REQUESTER_B_PASSWORD;
    const reviewerPassword = process.env.REVIEWER_PASSWORD;

    const validPassword = (
        value: string | undefined,
    ): value is string =>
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

    const client = new Client({
        connectionString: databaseUrl,
        connectionTimeoutMillis: 30000,
        query_timeout: 30000,
    });

    let connected = false;
    let transaction = false;

    try {
        // 1. Connect to the configured database.
        currentStage = "database_connection";

        await client.connect();
        connected = true;

        // 2. Validate the connection URL.
        currentStage = "database_url_validation";

        // Cloud SQL Unix-socket URLs have an empty hostname, so Node's
        // URL constructor cannot parse them. Validate the connection string
        // directly instead.
        const match = /^(postgres|postgresql):\/\/([^:/?#]+):([^@/?#]*)@\/([^?#]+)(?:\?([^#]*))?$/.exec(
            databaseUrl,
        );

        if (!match) {
            throw new Error("Invalid PostgreSQL Unix-socket connection URL.");
        }

const [
    ,
    protocol,
    rawUsername,
    ,
    rawDatabaseName,
    rawQuery = "",
] = match;

const username = decodeURIComponent(rawUsername);
const databaseName = decodeURIComponent(rawDatabaseName);
const params = new URLSearchParams(rawQuery);

if (
    !["postgres:", "postgresql:"].includes(`${protocol}:`) ||
    username !== expectedDatabaseUser ||
    databaseName !== expectedDatabaseName ||
    params.get("host") !== expectedDatabaseHost ||
    params.get("schema") !== expectedSchema
) {
    throw new Error(
        "Unexpected database connection configuration.",
    );
}
// 3. Verify the actual PostgreSQL identity.
currentStage = "database_identity_check";

const identity = await client.query<{
    role: string;
    database: string;
}>(
    `SELECT
        current_user AS role,
        current_database() AS database`,
);

if (
    identity.rows[0]?.role !== expectedDatabaseUser ||
    identity.rows[0]?.database !== expectedDatabaseName
) {
    throw new Error("Unexpected database identity.");
}
        // 4. Begin the transaction.
        currentStage = "transaction_start";

        await client.query("BEGIN");
        transaction = true;
        transactionStarted = true;

        // 5. Verify the original accounts and their identities.
        currentStage = "existing_account_verification";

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

        if (
            existing.rows.length !== 2 ||
            !requester ||
            !reviewer
        ) {
            throw new Error(
                "Existing account verification failed.",
            );
        }

        // 6. Ensure target email addresses do not already exist.
        currentStage = "target_email_check";

        const targets = await client.query<{ email: string }>(
            `SELECT "email"
             FROM public."User"
             WHERE "email" = ANY($1::text[])`,
            [[requesterAEmail, requesterBEmail, reviewerEmail]],
        );

        if (targets.rows.length !== 0) {
            throw new Error(
                "A target email address already exists.",
            );
        }

        // 7. Hash all three passwords.
        currentStage = "password_hashing";

        const [requesterAHash, requesterBHash, reviewerHash] =
            await Promise.all([
                bcrypt.hash(requesterAPassword, 12),
                bcrypt.hash(requesterBPassword, 12),
                bcrypt.hash(reviewerPassword, 12),
            ]);

        // 8. Update the original Requester account.
        currentStage = "requester_a_update";

        const requesterUpdate = await client.query(
            `UPDATE public."User"
             SET "email" = $1, "passwordHash" = $2
             WHERE "id" = $3 AND "role" = 'REQUESTER'`,
            [requesterAEmail, requesterAHash, requester.id],
        );

        if (requesterUpdate.rowCount !== 1) {
            throw new Error("Requester A update failed.");
        }

        // 9. Update the original Reviewer account.
        currentStage = "reviewer_update";

        const reviewerUpdate = await client.query(
            `UPDATE public."User"
             SET "email" = $1, "passwordHash" = $2
             WHERE "id" = $3 AND "role" = 'REVIEWER'`,
            [reviewerEmail, reviewerHash, reviewer.id],
        );

        if (reviewerUpdate.rowCount !== 1) {
            throw new Error("Reviewer update failed.");
        }

        // 10. Insert the second Requester account.
        currentStage = "requester_b_insert";

        const requesterBInsert = await client.query<{
            id: number;
        }>(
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
            throw new Error(
                "Requester B insert verification failed.",
            );
        }

        // 11. Read back all three accounts for verification.
        currentStage = "final_account_verification";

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
            (user) => user.email === requesterAEmail,
        );

        const verifiedRequesterB = verification.rows.find(
            (user) => user.email === requesterBEmail,
        );

        const verifiedReviewer = verification.rows.find(
            (user) => user.email === reviewerEmail,
        );

        // 12. Verify supplied passwords against stored hashes.
        currentStage = "password_verification";

        const passwordsMatch =
            verifiedRequesterA !== undefined &&
            verifiedRequesterB !== undefined &&
            verifiedReviewer !== undefined &&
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

        // 13. Verify IDs, roles, emails, and bcrypt cost.
        const finalAccountsValid =
            verification.rows.length === 3 &&
            verification.rows.some(
                (user) =>
                    user.id === requester.id &&
                    user.email === requesterAEmail &&
                    user.role === "REQUESTER" &&
                    bcrypt.getRounds(user.passwordHash) === 12,
            ) &&
            verification.rows.some(
                (user) =>
                    user.id === reviewer.id &&
                    user.email === reviewerEmail &&
                    user.role === "REVIEWER" &&
                    bcrypt.getRounds(user.passwordHash) === 12,
            ) &&
            verification.rows.some(
                (user) =>
                    user.id === requesterBInsert.rows[0].id &&
                    user.email === requesterBEmail &&
                    user.role === "REQUESTER" &&
                    bcrypt.getRounds(user.passwordHash) === 12,
            );

        if (!finalAccountsValid) {
            throw new Error(
                "Final account verification failed.",
            );
        }

        // 14. Commit only after all verification succeeds.
        currentStage = "transaction_commit";

        await client.query("COMMIT");
        transaction = false;

        currentStage = "completed";

        console.log(
            JSON.stringify({
                event: "uat_accounts_created",
                accountCount: 3,
                accounts: [
                    {
                        id: requester.id,
                        email: requesterAEmail,
                        role: "REQUESTER",
                    },
                    {
                        id: requesterBInsert.rows[0].id,
                        email: requesterBEmail,
                        role: "REQUESTER",
                    },
                    {
                        id: reviewer.id,
                        email: reviewerEmail,
                        role: "REVIEWER",
                    },
                ],
                existingIdsPreserved: true,
                passwordVerification: "passed",
            }),
        );
    } finally {
        // 15. Roll back any uncommitted transaction.
        if (transaction) {
            currentStage = "transaction_rollback";

            try {
                await client.query("ROLLBACK");
                transactionRolledBack = true;
                transaction = false;
            } catch {
                transactionRolledBack = false;
            }
        }

        if (connected) {
            await client.end();
        }
    }
}

main().catch((error: unknown) => {
    const err = error as {
        code?: string;
        name?: string;
    };

    console.error(
        JSON.stringify({
            event: "uat_provisioning_failed",
            stage: currentStage,
            errorName: err.name ?? "UnknownError",
            errorCode: err.code ?? "NO_ERROR_CODE",
            transactionStarted,
            transactionRolledBack,
        }),
    );

    process.exitCode = 1;
});
