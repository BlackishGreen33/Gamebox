import { randomUUID, sign } from "node:crypto";

import { Pool } from "pg";

export const isolatedDatabase = process.env.GAMEBOX_E2E_DATABASE_URL;

export function sessionToken(baseURL: string, user: string, org?: string, overrides = {}) {
  const key = process.env.GAMEBOX_E2E_SIGNING_KEY;
  if (!key) throw new Error("The isolated Clerk signing key is missing");
  const now = Math.floor(Date.now() / 1000);
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT", cat: "cl_B7d4PD111AAA", kid: "gamebox-fixture" });
  const claims = encode({
    iss: "https://clerk.gamebox.test",
    azp: baseURL,
    sub: user,
    sid: `sess_${user}`,
    iat: now,
    exp: now + 300,
    nbf: now - 5,
    v: 2,
    o: org ? { id: org, slg: org, rol: "member", per: "" } : undefined,
    ...overrides,
  });
  const payload = `${header}.${claims}`;
  return `${payload}.${sign("RSA-SHA256", Buffer.from(payload), key).toString("base64url")}`;
}

export async function isolatedWorkspace() {
  if (!isolatedDatabase) throw new Error("The isolated PostgreSQL URL is missing");
  const db = new Pool({ connectionString: isolatedDatabase });
  const orgA = `org_${randomUUID()}`;
  const orgB = `org_${randomUUID()}`;
  const gameA = randomUUID();
  const gameB = randomUUID();
  const projectA = randomUUID();
  const projectB = randomUUID();
  const anna = "user_anna";
  const ben = "user_ben";
  const clean = async () => {
    try {
      await db.query("delete from games where org_id in ($1, $2)", [orgA, orgB]);
      await db.query("delete from game_projects where org_id in ($1, $2)", [orgA, orgB]);
    } finally {
      await db.end();
    }
  };
  try {
    await db.query(
      "insert into game_projects (id, org_id, title) values ($1, $2, 'Project A'), ($3, $4, 'Project B')",
      [projectA, orgA, projectB, orgB],
    );
    await db.query("insert into games (id, org_id, title) values ($1, $2, 'Game A'), ($3, $4, 'Game B')", [
      gameA,
      orgA,
      gameB,
      orgB,
    ]);
  } catch (error) {
    await clean();
    throw error;
  }
  return { db, orgA, orgB, gameA, gameB, projectA, projectB, anna, ben, clean };
}
