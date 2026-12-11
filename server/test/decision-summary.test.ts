
import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/prisma";

const owner = request.agent(app);
const emptyOwner = request.agent(app);
const legacyOwner = request.agent(app);
const reviewer = request.agent(app);

let reviewerId: number;

async function createDecisionRequest(
  requesterId: number,
  status: "APPROVED" | "REJECTED" | "RETURNED" | "PENDING",
) {
  return prisma.request.create({
    data: {
      requesterId,
      title: `F07 ${status} request`,
      description: "Decision summary test fixture",
      status,
    },
  });
}

async function createEvent(
  requestId: number,
  action: "APPROVED" | "REJECTED" | "RETURNED" | "RESUBMITTED",
  actorId: number,
) {
  await prisma.reviewEvent.create({
    data: {
      requestId,
      actorId,
      action,
      occurredAt: new Date(),
      reason:
        action === "RESUBMITTED"
          ? null
          : `F07 test ${action.toLowerCase()} reason`,
    },
  });
}

beforeAll(async () => {
  const { passwordHash } = await prisma.user.findUniqueOrThrow({
    where: { email: "requester@example.test" },
  });

  const ownerUser = await prisma.user.create({
    data: {
      email: "f07-owner@example.test",
      role: "REQUESTER",
      passwordHash,
    },
  });

  const emptyUser = await prisma.user.create({
    data: {
      email: "f07-empty@example.test",
      role: "REQUESTER",
      passwordHash,
    },
  });

  const foreignUser = await prisma.user.create({
  data: {
    email: "f07-foreign@example.test",
    role: "REQUESTER",
    passwordHash,
  },
});

  const legacyUser = await prisma.user.create({
    data: {
      email: "f07-legacy@example.test",
      role: "REQUESTER",
      passwordHash,
    },
  });

  const reviewerUser = await prisma.user.findUniqueOrThrow({
    where: { email: "reviewer@example.test" },
  });

  reviewerId = reviewerUser.id;

  await owner.post("/api/auth/login")
    .send({ email: ownerUser.email, password: "RequesterDemo334!" })
    .expect(200);

  await emptyOwner.post("/api/auth/login")
    .send({ email: emptyUser.email, password: "RequesterDemo334!" })
    .expect(200);

  await legacyOwner.post("/api/auth/login")
    .send({ email: legacyUser.email, password: "RequesterDemo334!" })
    .expect(200);

  await reviewer.post("/api/auth/login")
    .send({ email: reviewerUser.email, password: "ReviewerDemo334!" })
    .expect(200);

  // Owner: one approval event.
  const approved = await createDecisionRequest(ownerUser.id, "APPROVED");
  await createEvent(approved.id, "APPROVED", reviewerId);

  // Owner: one rejection event.
  const rejected = await createDecisionRequest(ownerUser.id, "REJECTED");
  await createEvent(rejected.id, "REJECTED", reviewerId);

  // Owner: two RETURNED events, with a resubmission between them.
  const returned = await createDecisionRequest(ownerUser.id, "PENDING");
  await createEvent(returned.id, "RETURNED", reviewerId);
  await createEvent(returned.id, "RESUBMITTED", ownerUser.id);
  await createEvent(returned.id, "RETURNED", reviewerId);

  // Another requester has a decision that must not appear in the owner's summary.
  const foreign = await createDecisionRequest(foreignUser.id, "APPROVED");
  await createEvent(foreign.id, "APPROVED", reviewerId);

  // Legacy decisions: final status and decision metadata, but no history event.
  await prisma.request.create({
    data: {
      requesterId: legacyUser.id,
      title: "Legacy approval",
      description: "Legacy decision without event",
      status: "APPROVED",
      reviewerId,
      decidedAt: new Date(),
    },
  });

  await prisma.request.create({
    data: {
      requesterId: legacyUser.id,
      title: "Legacy rejection",
      description: "Legacy decision without event",
      status: "REJECTED",
      reviewerId,
      decidedAt: new Date(),
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

it("F07-T01 counts decisions and repeated returns correctly", async () => {
  const result = await owner
    .get("/api/requests/mine/decision-summary")
    .expect(200);

  expect(result.body).toEqual({
    approved: 1,
    rejected: 1,
    returned: 2,
    total: 4,
  });
});

it("F07-T01 returns zero counts when the requester has no decisions", async () => {
  const result = await emptyOwner
    .get("/api/requests/mine/decision-summary")
    .expect(200);

  expect(result.body).toEqual({
    approved: 0,
    rejected: 0,
    returned: 0,
    total: 0,
  });
});

it("F07-T02 isolates summaries to the authenticated requester", async () => {
  const result = await owner
    .get("/api/requests/mine/decision-summary")
    .query({ requesterId: 999999 })
    .expect(200);

  expect(result.body).toEqual({
    approved: 1,
    rejected: 1,
    returned: 2,
    total: 4,
  });

  expect(Object.keys(result.body).sort()).toEqual([
    "approved",
    "rejected",
    "returned",
    "total",
  ]);
});

it("F07-T02 rejects unauthenticated and Reviewer access", async () => {
  await request(app)
    .get("/api/requests/mine/decision-summary")
    .expect(401);

  await reviewer
    .get("/api/requests/mine/decision-summary")
    .expect(403);
});

it("F07-T03 counts legacy approvals and rejections exactly once", async () => {
  const result = await legacyOwner
    .get("/api/requests/mine/decision-summary")
    .expect(200);

  expect(result.body).toEqual({
    approved: 1,
    rejected: 1,
    returned: 0,
    total: 2,
  });
});
