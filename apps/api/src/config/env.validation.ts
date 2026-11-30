import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

/** log: emails are only recorded, nothing leaves the server (the default). smtp: they are really sent. */
export enum MailTransportKind {
  Log = 'log',
  Smtp = 'smtp',
}

// `KEY=` in a .env file arrives as "", which should mean "not set".
const emptyToUndefined = ({ value }: { value: unknown }) => (value === '' ? undefined : value);

const usesSmtp = (env: EnvironmentVariables) => env.MAIL_TRANSPORT === MailTransportKind.Smtp;

export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 4000;

  @Matches(/^postgres(ql)?:\/\/.+/, {
    message: 'DATABASE_URL must start with postgres:// or postgresql://',
  })
  DATABASE_URL: string;

  @Matches(/^https?:\/\/[^/]+$/, {
    message: 'WEB_ORIGIN must be an origin such as http://localhost:3000 (no path, no trailing slash)',
  })
  WEB_ORIGIN: string;

  // A plain Boolean("false") is true, so the string is compared explicitly.
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  AUTH_DISABLED: boolean = false;

  /**
   * Signs the staff sign-in tokens. Long and random: `openssl rand -base64 48`. Without it, admin routes
   * stay locked (unless AUTH_DISABLED in local development). Changing it signs everyone out.
   */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MinLength(32, { message: 'AUTH_TOKEN_SECRET must be at least 32 characters' })
  AUTH_TOKEN_SECRET?: string;

  /** Booking emails. Left unset, nothing is sent: each email is only recorded and shown as "Logged only". */
  @Transform(({ value }) => (value === '' || value === undefined ? MailTransportKind.Log : value))
  @IsEnum(MailTransportKind, { message: 'MAIL_TRANSPORT must be log or smtp' })
  MAIL_TRANSPORT: MailTransportKind = MailTransportKind.Log;

  @Transform(({ value }) => (value === '' || value === undefined ? 'smtp.gmail.com' : value))
  @IsString()
  SMTP_HOST: string = 'smtp.gmail.com';

  @Transform(({ value }) => (value === '' || value === undefined ? 465 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(65535)
  SMTP_PORT: number = 465;

  /** The mailbox that sends. With Gmail, this is the address customers see as the sender. */
  @Transform(emptyToUndefined)
  @ValidateIf(usesSmtp)
  @IsEmail({}, { message: 'SMTP_USER must be an email address when MAIL_TRANSPORT=smtp' })
  SMTP_USER?: string;

  /** A Gmail app password. Google shows it in groups of four, so spaces are dropped. */
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s/g, '') || undefined : value))
  @ValidateIf(usesSmtp)
  @IsString({ message: 'SMTP_PASSWORD is required when MAIL_TRANSPORT=smtp' })
  @IsNotEmpty({ message: 'SMTP_PASSWORD is required when MAIL_TRANSPORT=smtp' })
  SMTP_PASSWORD?: string;

  /** e.g. Goal International <info@pickupairport.online>. Defaults to that name with SMTP_USER. */
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  MAIL_FROM?: string;

  /** Who gets the "new booking" email: one address, or several separated by commas. */
  @Transform(emptyToUndefined)
  @ValidateIf(usesSmtp)
  @Matches(/^\s*[^\s@,]+@[^\s@,]+\.[^\s@,]+\s*(,\s*[^\s@,]+@[^\s@,]+\.[^\s@,]+\s*)*$/, {
    message: 'STAFF_NOTIFY_TO must be one or more email addresses, separated by commas, when MAIL_TRANSPORT=smtp',
  })
  STAFF_NOTIFY_TO?: string;
}

export function validate(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config);
  const errors = validateSync(env);

  if (errors.length > 0) {
    const problems = errors.flatMap((error) => Object.values(error.constraints ?? {}));
    throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  // Fail closed: the admin auth bypass must never be active outside local development.
  if (env.AUTH_DISABLED && env.NODE_ENV !== NodeEnv.Development) {
    throw new Error(
      `Invalid environment configuration:\n  - AUTH_DISABLED=true is only allowed when NODE_ENV=development (NODE_ENV is "${env.NODE_ENV}")`,
    );
  }

  return env;
}
