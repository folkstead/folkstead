import { Body, ConflictException, Controller, Get, Inject, Injectable, Put, Req, UseGuards } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { Request } from "express";
import { accountDetailFieldsSchema, saveAccountDetailsSchema } from "#members/contracts";
import type { AccountDetails } from "#members/contracts";
import { DATABASE, platformAccount, SessionGuard, validation } from "#platform/api";
import type { Database, MemberLifecycleSource } from "#platform/api";
import { accountDetails } from "./schema.js";

export const accountDetailsLifecycle: MemberLifecycleSource = {
  joined: () => undefined,
  suspended: () => undefined,
  left: () => undefined,
  accountDeleted(tx, accountId) {
    tx.delete(accountDetails).where(eq(accountDetails.accountId, accountId)).run();
  },
};

@Injectable()
export class AccountDetailsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  read(accountId: string): AccountDetails {
    const row = this.db.select().from(accountDetails).where(eq(accountDetails.accountId, accountId)).get();
    if (!row) return { revision: 0, details: { displayName: null, aboutMe: null, interests: null, town: null, website: null, birthday: null } };
    return { revision: row.revision, details: accountDetailFieldsSchema.parse(JSON.parse(row.details)) };
  }

  save(accountId: string, { expectedRevision, details }: ReturnType<typeof saveAccountDetailsSchema.parse>): AccountDetails {
    // Never reset the revision on clear. A stale device must not be able to restore removed details.
    const revision = expectedRevision + 1;
    const values = { revision, details: JSON.stringify(details) };
    const result = expectedRevision === 0
      ? this.db.insert(accountDetails).values({ accountId, ...values }).onConflictDoNothing().run()
      : this.db.update(accountDetails).set(values).where(and(
        eq(accountDetails.accountId, accountId), eq(accountDetails.revision, expectedRevision),
      )).run();
    if (!result.changes) throw new ConflictException({ code: "ACCOUNT_DETAILS_CHANGED" });
    return { revision, details };
  }
}

@Controller("api/account/details")
@UseGuards(SessionGuard)
export class AccountDetailsController {
  constructor(@Inject(AccountDetailsService) private readonly service: AccountDetailsService) {}

  @Get()
  read(@Req() request: Request) {
    return this.service.read(platformAccount(request).id);
  }

  @Put()
  save(@Req() request: Request, @Body() body: unknown) {
    return this.service.save(platformAccount(request).id, validation(saveAccountDetailsSchema, body));
  }
}
