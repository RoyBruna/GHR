import { pgEnum } from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['OWNER', 'MANAGER', 'EMPLOYEE']);

export const userStatusEnum = pgEnum('user_status', ['INVITED', 'ACTIVE', 'DISABLED']);

export const clientTypeEnum = pgEnum('client_type', ['WEB', 'DESKTOP']);

export const authTokenPurposeEnum = pgEnum('auth_token_purpose', ['INVITATION', 'PASSWORD_RESET']);
