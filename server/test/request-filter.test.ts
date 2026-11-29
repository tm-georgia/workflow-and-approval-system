import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/prisma";
import { RequestStatus } from "../generated/prisma/client";

const owner = request.agent(app);
const statuses = Object.values(RequestStatus);
const ownIds = new Map<RequestStatus, number>();
let otherOwnerId: number;
let otherPendingId: number;

beforeAll(async () => {
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { email: "requester@example.test" } });
  const me = await prisma.user.create({ data: { email: "filter-owner@example.test", role: "REQUESTER", passwordHash } });
  const other = await prisma.user.create({ data: { email: "filter-other@example.test", role: "REQUESTER", passwordHash } });
  otherOwnerId = other.id;
  await owner.post("/api/auth/login").send({ email: me.email, password: "RequesterDemo334!" }).expect(200);
  for (const status of statuses) {
    const row = await prisma.request.create({ data: { requesterId: me.id, title: status, description: "Owned", status } });
    ownIds.set(status, row.id);
  }
  const foreign = await prisma.request.create({ data: {
    requesterId: other.id, title: "Other owner's request", description: "Private history", status: "PENDING",
  } });
  otherPendingId = foreign.id;
});

afterAll(async () => { await prisma.$disconnect(); });

it.each(statuses)("F06-T01 returns only the owner's %s requests", async (status) => {
  const result = await owner.get("/api/requests/mine").query({ status }).expect(200);
  expect(result.body.map((row: { id: number }) => row.id)).toEqual([ownIds.get(status)]);
});

it("F06-T02 keeps session scope when another owner has a matching status", async () => {
  const query = { status: "PENDING", requesterId: otherOwnerId };
  const result = await owner.get("/api/requests/mine").query(query).expect(200);
  expect(result.body.map((row: { id: number }) => row.id)).toEqual([ownIds.get("PENDING")]);
  expect(result.text).not.toContain("Private history");
  await request(app).get("/api/requests/mine").query(query).expect(401);
  const reviewer = request.agent(app);
  await reviewer.post("/api/auth/login").send({ email: "reviewer@example.test", password: "ReviewerDemo334!" }).expect(200);
  await reviewer.get("/api/requests/mine").query(query).expect(403);
});

it("F06-T03 clears the filter and handles empty or invalid selections", async () => {
  await owner.get("/api/requests/mine?status=RETURNED").expect(200);
  const all = await owner.get("/api/requests/mine").expect(200);
  expect(new Set(all.body.map((row: { id: number }) => row.id))).toEqual(new Set(ownIds.values()));
  const other = request.agent(app);
  await other.post("/api/auth/login").send({ email: "filter-other@example.test", password: "RequesterDemo334!" }).expect(200);
  await other.get("/api/requests/mine?status=RETURNED").expect(200, []);
  const otherMatch = await other.get("/api/requests/mine?status=PENDING").expect(200);
  expect(otherMatch.body.map((row: { id: number }) => row.id)).toEqual([otherPendingId]);
  for (const query of ["status=", "status=unknown", "status=PENDING&status=APPROVED"]) {
    await owner.get(`/api/requests/mine?${query}`).expect(400);
  }
});
