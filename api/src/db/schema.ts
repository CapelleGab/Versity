import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  pgEnum,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const lockStatus = pgEnum("lock_status", ["active", "released", "recovered", "expired"]);
export const projectRole = pgEnum("project_role", ["owner", "admin", "member"]);
export const lockEventType = pgEnum("lock_event_type", [
  "acquired",
  "heartbeat",
  "released",
  "recovered",
  "expired",
]);

export const users = pgTable("users", {
  id: varchar("id", { length: 64 }).primaryKey(),
  displayName: text("display_name").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: varchar("token_hash", { length: 128 }).primaryKey(),
    userId: varchar("user_id", { length: 64 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sessions_user_idx").on(table.userId),
    index("sessions_expires_idx").on(table.expiresAt),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    codeHash: varchar("code_hash", { length: 128 }).primaryKey(),
    createdByUserId: varchar("created_by_user_id", { length: 64 }).references(() => users.id, {
      onDelete: "set null",
    }),
    usedByUserId: varchar("used_by_user_id", { length: 64 }).references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("invitations_expires_idx").on(table.expiresAt)],
);

export const projects = pgTable("projects", {
  id: varchar("id", { length: 64 }).primaryKey(),
  name: text("name").notNull(),
  repositoryUrl: text("repository_url").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: varchar("project_id", { length: 64 })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 64 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: projectRole("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("project_members_project_user_idx").on(table.projectId, table.userId)],
);

export const locks = pgTable(
  "locks",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    projectId: varchar("project_id", { length: 64 })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    pathKey: text("path_key").notNull(),
    ownerUserId: varchar("owner_user_id", { length: 64 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: lockStatus("status").notNull().default("active"),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }).defaultNow().notNull(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }).defaultNow().notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (table) => [
    index("locks_project_idx").on(table.projectId),
    uniqueIndex("locks_active_path_idx")
      .on(table.projectId, table.pathKey)
      .where(sql`${table.status} = 'active'`),
  ],
);

export const lockEvents = pgTable(
  "lock_events",
  {
    id: varchar("id", { length: 64 }).primaryKey(),
    lockId: varchar("lock_id", { length: 64 })
      .notNull()
      .references(() => locks.id, { onDelete: "cascade" }),
    projectId: varchar("project_id", { length: 64 })
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    actorUserId: varchar("actor_user_id", { length: 64 }).references(() => users.id, {
      onDelete: "set null",
    }),
    type: lockEventType("type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("lock_events_lock_idx").on(table.lockId, table.createdAt),
    index("lock_events_project_idx").on(table.projectId, table.createdAt),
  ],
);
