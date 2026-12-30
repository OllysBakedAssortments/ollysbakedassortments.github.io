// Phase 04A: canonical pack rules (integer cents). Keep v1 immutable for existing holds.
const GIRAFFE_PACK_RULES = Object.freeze({version:'v1', specialtySurchargeCents:100,
  sizes:Object.freeze(Object.assign(Object.create(null), {
    lil:Object.freeze({quantity:3,baseCents:1000}),
    tall:Object.freeze({quantity:6,baseCents:1800}),
    feast:Object.freeze({quantity:13,baseCents:4000})
  }))
});
const giraffePackSizes = () => Object.entries(GIRAFFE_PACK_RULES.sizes).map(([size,rules])=>({size,...rules}));
const giraffePackConfig = () => ({configurationVersion:GIRAFFE_PACK_RULES.version,packSizes:giraffePackSizes(),specialtySurchargeCents:GIRAFFE_PACK_RULES.specialtySurchargeCents});
// Phase 04C.1: shared pack arithmetic; callers validate composition and eligibility.
const giraffePackPrice = (baseCents, specialtyCookies) => {
  const specialtySurchargeCents = specialtyCookies * GIRAFFE_PACK_RULES.specialtySurchargeCents;
  return {specialtySurchargeCents, totalCents: baseCents + specialtySurchargeCents};
};
const COOKIE_CATALOG = {
  'salted-caramel-bliss': {
    name: 'Salted Caramel Bliss',
    priceCents: 400
  },

  'brown-butter-bliss': {
    name: 'Brown Butter Bliss',
    priceCents: 400
  },

  'biscoff-lava-crunch': {
    name: 'Biscoff Lava Crunch',
    priceCents: 400
  },

  'campfire-crunch': {
    name: 'Campfire Crunch',
    priceCents: 500
  },

  'peanut-campfire-crunch': {
    name: 'Peanut Campfire Crunch',
    priceCents: 500
  },

  'plain-jane': {
    name: 'Plain Jane',
    priceCents: 400
  }
};

/* =========================================
   OBA LOCAL DELIVERY CONFIGURATION
========================================== */

const DELIVERY_ORIGIN =
  '5842 Dugan Avenue, La Mesa, CA 91942';

const DELIVERY_BASE_MILES = 2;
const DELIVERY_BASE_FEE_CENTS = 500;

const DELIVERY_PER_MILE_CENTS = 150;

const MAX_DELIVERY_MILES = 10;

const METERS_PER_MILE = 1609.344;

const SQUARE_WEBHOOK_URL =
  'https://oba-checkout.ollysbakedassortments.workers.dev/square-webhook';


/* =========================================
   CREW AUTH CRYPTO HELPERS
========================================= */

const CREW_PASSWORD_ITERATIONS = 100000;
const CREW_SESSION_BYTES = 32;

const CREW_LOGIN_WINDOW_MINUTES = 15;
const CREW_LOGIN_MAX_EMAIL_FAILURES = 5;
const CREW_LOGIN_MAX_IP_FAILURES = 10;

const CREW_PASSWORD_RESET_RATE_WINDOW_MINUTES = 30;
const CREW_PASSWORD_RESET_MAX_EMAIL_REQUESTS = 3;
const CREW_PASSWORD_RESET_MAX_IP_REQUESTS = 10;
const CREW_PASSWORD_RESET_ATTEMPT_RETENTION_DAYS = 7;
const CREW_PASSWORD_RESET_RECORD_RETENTION_DAYS = 7;

const CREW_RECOVERY_CODE_COUNT = 8;
const CREW_RECOVERY_CODE_BYTES = 16;
const CREW_RECOVERY_RATE_WINDOW_MINUTES = 30;
const CREW_RECOVERY_MAX_EMAIL_ATTEMPTS = 5;
const CREW_RECOVERY_MAX_IP_ATTEMPTS = 12;
const CREW_RECOVERY_ATTEMPT_RETENTION_DAYS = 7;

const CREW_ALLOWED_ORIGIN =
  'https://ollysbakedassortments.com';

const CREW_ORIGIN_PROTECTED_PATHS =
  new Set([
    '/inventory/baked',
    '/inventory/adjust',
    '/inventory/location',
    '/inventory/transfer',
    '/crew/reviews/import',
    '/crew/reviews/save',
    '/crew/reviews/access',
    '/crew/reviews/action',
    '/crew/reviews/permanent-delete'
  ]);

function bytesToBase64Url(bytes) {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const base64 =
    value
      .replace(/-/g, '+')
      .replace(/_/g, '/');

  const padded =
    base64 +
    '='.repeat(
      (4 - (base64.length % 4)) % 4
    );

  const binary = atob(padded);

  return Uint8Array.from(
    binary,
    character => character.charCodeAt(0)
  );
}

function constantTimeEqualBytes(left, right) {
  if (left.length !== right.length) {
    return false;
  }

  let difference = 0;

  for (let index = 0; index < left.length; index++) {
    difference |= left[index] ^ right[index];
  }

  return difference === 0;
}

async function deriveCrewPasswordHash(
  password,
  salt,
  iterations = CREW_PASSWORD_ITERATIONS
) {
  const encoder = new TextEncoder();

  const keyMaterial =
    await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      {
        name: 'PBKDF2'
      },
      false,
      ['deriveBits']
    );

  const derivedBits =
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt,
        iterations
      },
      keyMaterial,
      256
    );

  return new Uint8Array(derivedBits);
}

async function hashCrewPassword(password) {
  if (
    typeof password !== 'string' ||
    password.length < 12
  ) {
    throw new Error(
      'Crew password must be at least 12 characters.'
    );
  }

  const salt =
    crypto.getRandomValues(
      new Uint8Array(16)
    );

  const hash =
    await deriveCrewPasswordHash(
      password,
      salt
    );

  return [
    'pbkdf2_sha256',
    String(CREW_PASSWORD_ITERATIONS),
    bytesToBase64Url(salt),
    bytesToBase64Url(hash)
  ].join('$');
}

async function verifyCrewPassword(
  password,
  storedPasswordHash
) {
  if (
    typeof password !== 'string' ||
    typeof storedPasswordHash !== 'string'
  ) {
    return false;
  }

  const parts =
    storedPasswordHash.split('$');

  if (
    parts.length !== 4 ||
    parts[0] !== 'pbkdf2_sha256'
  ) {
    return false;
  }

  const iterations =
    Number(parts[1]);

  if (
    !Number.isSafeInteger(iterations) ||
    iterations < 1
  ) {
    return false;
  }

  try {
    const salt =
      base64UrlToBytes(parts[2]);

    const expectedHash =
      base64UrlToBytes(parts[3]);

    const actualHash =
      await deriveCrewPasswordHash(
        password,
        salt,
        iterations
      );

    return constantTimeEqualBytes(
      actualHash,
      expectedHash
    );

  } catch {
    return false;
  }
}

function createCrewSessionToken() {
  const tokenBytes =
    crypto.getRandomValues(
      new Uint8Array(CREW_SESSION_BYTES)
    );

  return bytesToBase64Url(tokenBytes);
}

async function hashCrewSessionToken(token) {
  const encoder = new TextEncoder();

  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(token)
    );

  return bytesToBase64Url(
    new Uint8Array(digest)
  );
}

/* =========================================
   CREW PASSWORD RESET HELPERS
========================================= */

const CREW_PASSWORD_RESET_BYTES = 32;

const CREW_PASSWORD_RESET_TTL_MINUTES = 30;
const CREW_INVITATION_TTL_DAYS = 7;

const CREW_RECOVERY_EMAIL_VERIFICATION_BYTES = 32;
const CREW_RECOVERY_EMAIL_VERIFICATION_TTL_MINUTES = 30;

function createCrewRecoveryEmailVerificationToken() {
  const tokenBytes =
    crypto.getRandomValues(
      new Uint8Array(
        CREW_RECOVERY_EMAIL_VERIFICATION_BYTES
      )
    );

  return bytesToBase64Url(tokenBytes);
}

async function hashCrewRecoveryEmailVerificationToken(token) {
  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(token)
    );

  return bytesToBase64Url(
    new Uint8Array(digest)
  );
}

function getCrewRecoveryEmailVerificationExpiry() {
  return new Date(
    Date.now() +
      CREW_RECOVERY_EMAIL_VERIFICATION_TTL_MINUTES *
        60 *
        1000
  ).toISOString();
}

function createCrewPasswordResetToken() {
  const tokenBytes =
    crypto.getRandomValues(
      new Uint8Array(
        CREW_PASSWORD_RESET_BYTES
      )
    );

  return bytesToBase64Url(tokenBytes);
}


async function hashCrewPasswordResetToken(token) {
  const encoder =
    new TextEncoder();

  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      encoder.encode(token)
    );

  return bytesToBase64Url(
    new Uint8Array(digest)
  );
}


function getCrewPasswordResetExpiry() {
  return new Date(
    Date.now() +
      CREW_PASSWORD_RESET_TTL_MINUTES *
        60 *
        1000
  ).toISOString();
}

/* =========================================
   CREW RECOVERY CODE HELPERS
========================================= */

const CREW_RECOVERY_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function createCrewRecoveryCode() {
  const randomBytes =
    crypto.getRandomValues(
      new Uint8Array(CREW_RECOVERY_CODE_BYTES)
    );

  let code = '';

  for (let index = 0; index < 16; index += 1) {
    code +=
      CREW_RECOVERY_ALPHABET[
        randomBytes[index % randomBytes.length] %
          CREW_RECOVERY_ALPHABET.length
      ];
  }

  return `OBA-${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}-${code.slice(12, 16)}`;
}

function normalizeCrewRecoveryCode(value) {
  const compact =
    String(value ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

  if (compact.startsWith('OBA')) {
    return compact.slice(3);
  }

  return compact;
}

async function hashCrewRecoveryCode(value) {
  const normalized =
    normalizeCrewRecoveryCode(value);

  if (!normalized) {
    return null;
  }

  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(normalized)
    );

  return bytesToBase64Url(
    new Uint8Array(digest)
  );
}

/* =========================================
   OBA EMAIL SERVICE — GMAIL API
========================================= */

function sanitizeEmailHeader(value) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function encodeBase64UrlUtf8(value) {
  const bytes =
    new TextEncoder().encode(value);

  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getOBAGmailAccessToken(env) {
  const clientId = env.OBA_GMAIL_CLIENT_ID;
  const clientSecret = env.OBA_GMAIL_CLIENT_SECRET;
  const refreshToken = env.OBA_GMAIL_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Gmail API credentials are not configured.');
  }

  const tokenResponse = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
      })
    }
  );

  const tokenData = await tokenResponse.json();

  if (!tokenResponse.ok || typeof tokenData?.access_token !== 'string') {
    console.error('Gmail OAuth token exchange failed.', {
      status: tokenResponse.status,
      code: tokenData?.error ?? null
    });
    throw new Error('Unable to authenticate with Gmail.');
  }

  return tokenData.access_token;
}

function encodeMimeHeaderUtf8(value) {
  const text = sanitizeEmailHeader(value);
  if (!/[^\x20-\x7E]/.test(text)) return text;
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function buildOBAEmailMessage({
  fromEmail,
  fromName,
  to,
  subject,
  text,
  html,
  replyTo
}) {
  const safeFromEmail = sanitizeEmailHeader(fromEmail);
  const safeFromName = sanitizeEmailHeader(fromName);
  const safeTo = sanitizeEmailHeader(to);
  const safeSubject = encodeMimeHeaderUtf8(subject);
  const safeReplyTo = sanitizeEmailHeader(replyTo);
  const boundary = `oba_${crypto.randomUUID()}`;

  const headers = [
    `From: ${safeFromName} <${safeFromEmail}>`,
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0'
  ];

  if (safeReplyTo) {
    headers.push(`Reply-To: ${safeReplyTo}`);
  }

  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  return [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
    `--${boundary}--`,
    ''
  ].join('\r\n');
}

async function sendOBAGmailEmail(env, messageOptions) {
  const accessToken = await getOBAGmailAccessToken(env);
  const message = buildOBAEmailMessage(messageOptions);

  const gmailResponse = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        raw: encodeBase64UrlUtf8(message)
      })
    }
  );

  const gmailData = await gmailResponse.json();

  if (!gmailResponse.ok) {
    console.error('OBA Gmail provider send failed.', {
      status: gmailResponse.status,
      code: gmailData?.error?.code ?? null
    });
    throw new Error('Unable to send OBA email.');
  }

  return {
    provider: 'gmail',
    messageId: gmailData?.id ?? null,
    threadId: gmailData?.threadId ?? null
  };
}

async function sendOBAEmail(
  env,
  {
    to,
    subject,
    text,
    html,
    replyTo = null
  }
) {
  const provider = String(env.OBA_MAIL_PROVIDER || 'gmail')
    .trim()
    .toLowerCase();
  const fromEmail = sanitizeEmailHeader(env.OBA_EMAIL_FROM);
  const fromName = sanitizeEmailHeader(env.OBA_EMAIL_FROM_NAME || 'OBA Cookies');
  const safeTo = sanitizeEmailHeader(to);
  const configuredReplyTo = sanitizeEmailHeader(
    replyTo || env.OBA_EMAIL_REPLY_TO || fromEmail
  );

  if (!fromEmail) {
    throw new Error('OBA email sender is not configured.');
  }

  if (!safeTo) {
    throw new Error('OBA email recipient is not configured.');
  }

  const messageOptions = {
    fromEmail,
    fromName,
    to: safeTo,
    subject,
    text,
    html,
    replyTo: configuredReplyTo
  };

  switch (provider) {
    case 'gmail':
      return sendOBAGmailEmail(env, messageOptions);

    default:
      console.error('Unsupported OBA mail provider.', { provider });
      throw new Error('OBA mail provider is not configured.');
  }
}


/* =========================================
   CREW LOGIN SECURITY
========================================= */

async function hashCrewLoginIp(request) {
  const rawIp =
    request.headers.get('CF-Connecting-IP') || '';

  if (!rawIp) {
    return null;
  }

  const encoded =
    new TextEncoder().encode(rawIp);

  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      encoded
    );

  return Array.from(
    new Uint8Array(digest)
  )
    .map(byte =>
      byte
        .toString(16)
        .padStart(2, '0')
    )
    .join('');
}


async function hashCrewSecurityValue(value) {
  const normalized =
    typeof value === 'string'
      ? value.trim().toLowerCase()
      : '';

  if (!normalized) {
    return null;
  }

  const digest =
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(normalized)
    );

  return bytesToBase64Url(
    new Uint8Array(digest)
  );
}


function requiresStrictCrewOrigin(
  pathname,
  method
) {
  if (method !== 'POST') {
    return false;
  }

  return (
    pathname.startsWith('/crew/') ||
    CREW_ORIGIN_PROTECTED_PATHS.has(pathname)
  );
}


function hasAllowedCrewOrigin(request) {
  return (
    request.headers.get('Origin') ===
    CREW_ALLOWED_ORIGIN
  );
}


async function recordCrewSecurityEvent(
  env,
  {
    eventType,
    crewUserId = null,
    resetId = null,
    ipHash = null,
    details = null
  }
) {
  try {
    await env.OBA_DB
      .prepare(`
        INSERT INTO crew_security_events (
          event_id,
          event_type,
          crew_user_id,
          reset_id,
          ip_hash,
          details_json
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .bind(
        crypto.randomUUID(),
        eventType,
        crewUserId,
        resetId,
        ipHash,
        details
          ? JSON.stringify(details)
          : null
      )
      .run();
  } catch (error) {
    console.error(
      'Crew security audit write failed:',
      {
        eventType,
        message:
          error instanceof Error
            ? error.message
            : 'Unknown audit error'
      }
    );
  }
}

/* =========================================
   CREW SESSION + COOKIE HELPERS
========================================= */

const CREW_SESSION_COOKIE =
  'oba_crew_session';

const CREW_SESSION_TTL_SECONDS =
  60 * 60 * 12; // 12 hours absolute lifetime

const CREW_SESSION_IDLE_SECONDS =
  60 * 30; // 30 minutes inactivity

function parseCookies(request) {
  const cookieHeader =
    request.headers.get('Cookie');

  const cookies = {};

  if (!cookieHeader) {
    return cookies;
  }

  for (const cookiePart of cookieHeader.split(';')) {
    const separatorIndex =
      cookiePart.indexOf('=');

    if (separatorIndex < 0) {
      continue;
    }

    const name =
      cookiePart
        .slice(0, separatorIndex)
        .trim();

    const value =
      cookiePart
        .slice(separatorIndex + 1)
        .trim();

    if (name) {
      cookies[name] = value;
    }
  }

  return cookies;
}

function getCrewSessionTokenFromRequest(request) {
  const cookies =
    parseCookies(request);

  const token =
    cookies[CREW_SESSION_COOKIE];

  return (
    typeof token === 'string' &&
    token.length > 0
  )
    ? token
    : null;
}

function createCrewSessionCookie(token) {
  return [
    `${CREW_SESSION_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${CREW_SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'Secure',
    'SameSite=Strict'
  ].join('; ');
}

function createExpiredCrewSessionCookie() {
  return [
    `${CREW_SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'Secure',
    'SameSite=Strict'
  ].join('; ');
}

function getCrewSessionExpiry() {
  return new Date(
    Date.now() +
    CREW_SESSION_TTL_SECONDS * 1000
  ).toISOString();
}

async function getCrewSession(
  request,
  env
) {
  const token =
    getCrewSessionTokenFromRequest(
      request
    );

  if (!token) {
    return null;
  }

  const tokenHash =
    await hashCrewSessionToken(token);

  const session =
    await env.OBA_DB
      .prepare(`
        SELECT
          s.session_id,
          s.crew_user_id,
          s.created_at,
          s.expires_at,
          s.last_seen_at,

          u.email,
          u.first_name,
          u.last_name,
          u.role,
          u.status

        FROM crew_sessions AS s

        INNER JOIN crew_users AS u
          ON u.crew_user_id =
             s.crew_user_id

        WHERE
          s.token_hash = ?
          AND s.revoked_at IS NULL
          AND datetime(s.expires_at) >
              datetime('now')
          AND u.status = 'active'

        LIMIT 1
      `)
      .bind(tokenHash)
      .first();

  if (!session) {
    return null;
  }

  const lastSeenAt =
    new Date(
      String(session.last_seen_at)
        .replace(' ', 'T') + 'Z'
    );

  const idleMilliseconds =
    Date.now() - lastSeenAt.getTime();

  const maxIdleMilliseconds =
    CREW_SESSION_IDLE_SECONDS * 1000;

  if (
    !Number.isFinite(lastSeenAt.getTime()) ||
    idleMilliseconds > maxIdleMilliseconds
  ) {
    await env.OBA_DB
      .prepare(`
        UPDATE crew_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE session_id = ?
          AND revoked_at IS NULL
      `)
      .bind(session.session_id)
      .run();

    return null;
  }

  await env.OBA_DB
    .prepare(`
      UPDATE crew_sessions
      SET last_seen_at = CURRENT_TIMESTAMP
      WHERE session_id = ?
        AND revoked_at IS NULL
    `)
    .bind(session.session_id)
    .run();

  return {
    sessionId:
      session.session_id,

    crewUserId:
      Number(session.crew_user_id),

    email:
      session.email,

    firstName:
      session.first_name,

    lastName:
      session.last_name,

    role:
      session.role,

    createdAt:
      session.created_at,

    expiresAt:
      session.expires_at,

    lastSeenAt:
      new Date().toISOString()
  };
}


/* =========================================
   CREW PERMISSION HELPERS
========================================= */

async function getCrewBasePermission(
  env,
  crewSession,
  permissionKey
) {
  if (
    !crewSession ||
    !Number.isInteger(
      Number(crewSession.crewUserId)
    ) ||
    typeof permissionKey !== 'string' ||
    !permissionKey.trim()
  ) {
    return false;
  }

  const crewUserId =
    Number(crewSession.crewUserId);

  const role =
    String(crewSession.role || '')
      .trim()
      .toLowerCase();

  const normalizedPermissionKey =
    permissionKey.trim();


  /* =========================================
     OWNER HAS FULL CREW ACCESS
  ========================================== */

  if (role === 'owner') {
    return true;
  }


  /* =========================================
     REQUIRE SUPPORTED STAFF ROLE
  ========================================== */

  if (
    role !== 'crew' &&
    role !== 'manager'
  ) {
    return false;
  }


  /* =========================================
     USER-SPECIFIC OVERRIDE
  ========================================== */

  const permissionOverride =
    await env.OBA_DB
      .prepare(`
        SELECT
          override_value

        FROM crew_permission_overrides

        WHERE
          crew_user_id = ?
          AND permission_key = ?

        LIMIT 1
      `)
      .bind(
        crewUserId,
        normalizedPermissionKey
      )
      .first();

  if (permissionOverride) {
    return (
      permissionOverride.override_value ===
      'allow'
    );
  }


  /* =========================================
     ROLE DEFAULT
  ========================================== */

  const rolePermission =
    await env.OBA_DB
      .prepare(`
        SELECT
          allowed

        FROM crew_role_permissions

        WHERE
          role = ?
          AND permission_key = ?

        LIMIT 1
      `)
      .bind(
        role,
        normalizedPermissionKey
      )
      .first();

  return (
    rolePermission !== null &&
    Number(rolePermission.allowed) === 1
  );
}


function crewAccessContextValue(value) {
  if (value === null || value === undefined || value === '') return null;
  return String(value).trim() || null;
}

function crewAssignmentMatchesContext(row, context = {}) {
  const checks = [
    ['manager_key', 'managerKey'],
    ['record_type', 'recordType'],
    ['record_id', 'recordId'],
    ['section_key', 'sectionKey'],
    ['action_key', 'actionKey']
  ];
  return checks.every(([column, key]) => {
    const assigned = crewAccessContextValue(row[column]);
    if (assigned === null) return true;
    return assigned === crewAccessContextValue(context[key]);
  });
}

function crewAssignmentSpecificity(row) {
  if (crewAccessContextValue(row.action_key)) return 4;
  if (crewAccessContextValue(row.section_key)) return 3;
  if (crewAccessContextValue(row.record_type) || crewAccessContextValue(row.record_id)) return 2;
  if (crewAccessContextValue(row.manager_key)) return 1;
  return 0;
}

async function getCrewEffectiveAccessDecision(env, crewSession, permissionKey, context = {}) {
  const baseAllowed = await getCrewBasePermission(env, crewSession, permissionKey);
  const role = String(crewSession?.role || '').trim().toLowerCase();
  if (role === 'owner') return { allowed: true, source: 'owner', specificity: -1 };
  if (!crewSession || !Number.isInteger(Number(crewSession.crewUserId))) {
    return { allowed: false, source: 'unauthenticated', specificity: -1 };
  }

  if (role !== 'owner') {
    const explicit = await env.OBA_DB.prepare('SELECT override_value FROM crew_permission_overrides WHERE crew_user_id=? AND permission_key=? LIMIT 1').bind(Number(crewSession.crewUserId),String(permissionKey)).first();
    if (String(explicit?.override_value ?? '').toLowerCase() === 'deny' || explicit?.override_value === 0 || explicit?.override_value === '0') return {allowed:false,source:'account_explicit_deny',specificity:5};
  }
  const rows = await env.OBA_DB.prepare(`
    SELECT assignment_id, permission_key, manager_key, record_type, record_id,
           section_key, action_key, effect, reason, granted_by_crew_user_id,
           starts_at, expires_at, created_at
    FROM crew_access_assignments
    WHERE crew_user_id = ?
      AND permission_key = ?
      AND revoked_at IS NULL
      AND datetime(starts_at) <= CURRENT_TIMESTAMP
      AND (expires_at IS NULL OR datetime(expires_at) > CURRENT_TIMESTAMP)
  `).bind(Number(crewSession.crewUserId), String(permissionKey || '').trim()).all();

  const matching = (rows.results || [])
    .filter(row => crewAssignmentMatchesContext(row, context))
    .map(row => ({ ...row, specificity: crewAssignmentSpecificity(row) }))
    .sort((a, b) => {
      if (b.specificity !== a.specificity) return b.specificity - a.specificity;
      if (a.effect !== b.effect) return a.effect === 'deny' ? -1 : 1;
      return String(b.created_at || '').localeCompare(String(a.created_at || ''));
    });

  if (matching.length) {
    const winner = matching[0];
    return {
      allowed: winner.effect === 'allow',
      source: 'scoped_assignment',
      specificity: winner.specificity,
      assignmentId: winner.assignment_id,
      effect: winner.effect
    };
  }
  // Assignment inheritance is scoped to the exact Adventure and never grants approvals or global authority.
  if (!baseAllowed && role === 'crew' && context?.managerKey === 'adventures' && context?.recordType === 'adventure' && context?.recordId) {
    const rolePermissions = {
      setup:['adventures.setup.edit'],inventory:['adventures.inventory.manage'],chips:['adventures.chips.manage'],
      media:['adventures.media.manage'],community:['adventures.community.manage'],relationships:['adventures.relationships.manage'],
      checkin:['adventures.checkin.manage'],recap:['adventures.recap.edit','adventures.recap.submit'],
      updates:['adventures.updates.edit'],lifecycle:['adventures.lifecycle.transition'],
      adventure_lead:['adventures.setup.edit','adventures.inventory.manage','adventures.chips.manage','adventures.media.manage','adventures.community.manage','adventures.relationships.manage'],
      operations_lead:['adventures.checkin.manage','adventures.recap.edit','adventures.recap.submit','adventures.updates.edit','adventures.lifecycle.transition']
    };
    const rows = await env.OBA_DB.prepare("SELECT assignment_type FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND status='active' AND datetime(starts_at)<=CURRENT_TIMESTAMP AND (expires_at IS NULL OR datetime(expires_at)>CURRENT_TIMESTAMP)").bind(String(context.recordId),Number(crewSession.crewUserId)).all();
    if ((rows.results||[]).some(row=>(rolePermissions[row.assignment_type]||[]).includes(permissionKey))) {
      return {allowed:true,source:'adventure_assignment',specificity:2};
    }
  }
  return { allowed: baseAllowed, source: 'base_permission', specificity: -1 };
}

async function hasCrewPermission(env, crewSession, permissionKey, context = {}) {
  const decision = await getCrewEffectiveAccessDecision(env, crewSession, permissionKey, context);
  return decision.allowed === true;
}

async function requireCrewPermission(
  env,
  crewSession,
  permissionKey,
  context = {}
) {
  const allowed =
    await hasCrewPermission(
      env,
      crewSession,
      permissionKey,
      context
    );

  if (allowed) {
    return null;
  }

  return Response.json(
    {
      ok: false,
      authorized: false,
      error:
        'You do not have permission to perform this action.'
    },
    {
      status: 403,
      headers: {
        'Access-Control-Allow-Origin':
          CREW_ALLOWED_ORIGIN,

        'Access-Control-Allow-Credentials':
          'true',

        'Cache-Control':
          'no-store'
      }
    }
  );
}


async function getUnavailableReservationItems(
  env,
  dropId,
  requestedItems,
  excludeReservationId = null
) {
  const unavailableItems = [];

  for (const requestedItem of requestedItems) {

    const inventory =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,
            COALESCE((SELECT SUM(a.quantity_allocated)
              FROM inventory_allocations a JOIN inventory_locations l ON l.location_id=a.location_id
              WHERE a.inventory_item_id=i.inventory_item_id AND a.status='active'
                AND l.location_type='online' AND l.status='active'),0) AS online_quantity,

            COALESCE(
              SUM(
                CASE
                  WHEN
                    r.status = 'active'
                    AND julianday(r.expires_at) > julianday('now')
                    AND (
                      ? IS NULL
                      OR r.reservation_id != ?
                    )
                  THEN ri.quantity
                  ELSE 0
                END
              ),
              0
            ) AS quantity_reserved

          FROM inventory_items AS i

          LEFT JOIN cart_reservation_items AS ri
            ON ri.inventory_item_id =
              i.inventory_item_id

          LEFT JOIN cart_reservations AS r
            ON r.reservation_id =
              ri.reservation_id

          WHERE
            i.drop_id = ?
            AND i.product_id = ?

          GROUP BY
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold
        `)
        .bind(
          excludeReservationId,
          excludeReservationId,
          dropId,
          requestedItem.productId
        )
        .first();

    const available =
      inventory
        ? Math.max(
            0,
            Number(inventory.online_quantity) -
            Number(inventory.quantity_reserved)
          )
        : 0;

    if (
      !inventory ||
      requestedItem.quantity > available
    ) {
      unavailableItems.push({
        productId:
          requestedItem.productId,

        productName:
          requestedItem.productName,

        requested:
          requestedItem.quantity,

        available
      });
    }
  }

  return unavailableItems;
}


/* =========================================
   PUBLIC CONTACT FORM
========================================= */

const OBA_CONTACT_TYPES = new Set([
  'Order Help',
  'Custom Feast / Custom Order',
  'Market, Pop-Up or Event Request',
  'Collaboration / Business Inquiry',
  'General Question'
]);

function cleanContactText(value, maxLength = 500) {
  return typeof value === 'string'
    ? value.replace(/\u0000/g, '').trim().slice(0, maxLength)
    : '';
}

function escapeContactHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function validateContactEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

/* =========================================
   CREW RBAC REGISTRY + SHARED HELPERS
========================================= */

const CREW_PERMISSION_KEYS = [
  'dashboard.view','schedule.view',
  'inventory.view','inventory.add_baked','inventory.transfer','inventory.adjust','inventory.locations',
  'pickups.view','pickups.fulfill','pickups.modify',
  'adventures.view','adventures.create','adventures.edit','adventures.publish','adventures.updates','adventures.recap','adventures.relationships',
  'adventures.setup.edit','adventures.setup.schedule_protected','adventures.inventory.manage','adventures.chips.manage','adventures.media.manage','adventures.community.manage','adventures.relationships.manage','adventures.checkin.manage','adventures.recap.edit','adventures.recap.submit','adventures.recap.approve','adventures.recap.publish','adventures.updates.edit','adventures.updates.publish','adventures.updates.withdraw','adventures.lifecycle.transition','adventures.lifecycle.cancel','adventures.lifecycle.reopen','adventures.assignments.manage_operators','adventures.assignments.manage_leads','adventures.queue.view','adventures.queue.request','adventures.queue.review','adventures.override.crew','adventures.audit.view',
  'drops.view','drops.edit','drops.publish',
  'reviews.view','reviews.import','reviews.finalize','reviews.edit_any_rough','reviews.edit_final','reviews.verify','reviews.edit_verified','reviews.publish','reviews.unpublish','reviews.edit_published','reviews.trash_view','reviews.trash_restore','reviews.permanent_delete','reviews.view_audit',
  'longnecks.view','longnecks.view_private','longnecks.identity_edit','longnecks.account_manage','longnecks.preferences_manage','longnecks.faves_manage','longnecks.notes_manage','longnecks.membership_manage','rewards.view','rewards.adjust','bulletin.view','bulletin.draft','bulletin.send','polls.view','polls.manage',
  'analytics.view','products.view','products.manage','settings.view','settings.manage',
  'crew_access.view','crew.invite','crew.invite_manager','crew.recover','crew.roles','crew.permissions','crew.disable'
];
const CREW_PERMISSION_KEY_SET = new Set(CREW_PERMISSION_KEYS);

async function getCrewEffectivePermissions(env, crewUser) {
  const role = String(crewUser?.role || '').toLowerCase();
  if (role === 'owner') {
    return Object.fromEntries(CREW_PERMISSION_KEYS.map(key => [key, true]));
  }
  if (!['crew','manager'].includes(role)) {
    return Object.fromEntries(CREW_PERMISSION_KEYS.map(key => [key, false]));
  }
  const [roleRows, overrideRows] = await Promise.all([
    env.OBA_DB.prepare(`SELECT permission_key, allowed FROM crew_role_permissions WHERE role = ?`).bind(role).all(),
    env.OBA_DB.prepare(`SELECT permission_key, override_value FROM crew_permission_overrides WHERE crew_user_id = ?`).bind(Number(crewUser.crewUserId ?? crewUser.crew_user_id)).all()
  ]);
  const permissions = Object.fromEntries(CREW_PERMISSION_KEYS.map(key => [key, false]));
  for (const row of roleRows.results || []) {
    if (CREW_PERMISSION_KEY_SET.has(row.permission_key)) permissions[row.permission_key] = Number(row.allowed) === 1;
  }
  for (const row of overrideRows.results || []) {
    if (CREW_PERMISSION_KEY_SET.has(row.permission_key)) permissions[row.permission_key] = row.override_value === 'allow';
  }
  return permissions;
}

async function requireCrewAccessPermission(env, crewSession, permissionKey, corsHeaders) {
  const denial = await requireCrewPermission(env, crewSession, permissionKey);
  if (!denial) return null;
  return Response.json({ ok:false, authorized:false, error:'You do not have permission to perform this action.' }, { status:403, headers:{...corsHeaders,'Cache-Control':'no-store'} });
}

async function loadCrewTarget(env, crewUserId) {
  return env.OBA_DB.prepare(`SELECT crew_user_id, email, first_name, last_name, role, status, created_at, updated_at, last_login_at FROM crew_users WHERE crew_user_id = ? LIMIT 1`).bind(crewUserId).first();
}

function canAdministerCrewTarget(actor, target) {
  const actorRole = String(actor?.role || '').toLowerCase();
  const targetRole = String(target?.role || '').toLowerCase();
  if (!target || Number(actor?.crewUserId) === Number(target.crew_user_id)) return false;
  if (actorRole === 'owner') return targetRole !== 'owner';
  return actorRole === 'manager' && targetRole === 'crew';
}

async function recordCanonicalAuditEvent(env, { objectType, objectId, actorType = 'crew', actorId = null, action, reason = null, previousState = null, newState = null, metadata = null }) {
  const auditEventId = crypto.randomUUID();
  await env.OBA_DB.prepare(`
    INSERT INTO canonical_audit_events (
      audit_event_id, object_type, object_id, actor_type, actor_id, action, reason,
      previous_state_json, new_state_json, metadata_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    auditEventId, String(objectType), String(objectId), String(actorType),
    actorId === null ? null : String(actorId), String(action), reason ? String(reason) : null,
    previousState === null ? null : JSON.stringify(previousState),
    newState === null ? null : JSON.stringify(newState),
    metadata === null ? null : JSON.stringify(metadata)
  ).run();
  return auditEventId;
}

async function verifyCrewReauthentication(env, crewSession, password) {
  const cleanPassword = typeof password === 'string' ? password : '';
  if (!cleanPassword || !crewSession?.crewUserId) return false;
  const row = await env.OBA_DB.prepare(`SELECT password_hash, status FROM crew_users WHERE crew_user_id=? LIMIT 1`).bind(Number(crewSession.crewUserId)).first();
  if (!row || row.status !== 'active' || !row.password_hash) return false;
  return verifyCrewPassword(cleanPassword, row.password_hash);
}

function longneckRecordContext(longneckId, sectionKey = null, actionKey = null) {
  return { managerKey:'herd', recordType:'longneck', recordId:String(longneckId || ''), sectionKey, actionKey };
}

async function canCrewGrantPermission(env, crewSession, permissionKey, managerKey = null, effect = 'allow') {
  if (String(crewSession?.role || '').toLowerCase() === 'owner') return true;
  if (!(await hasCrewPermission(env, crewSession, 'crew.permissions'))) return false;
  if (effect === 'allow' && !(await hasCrewPermission(env, crewSession, permissionKey, managerKey ? { managerKey } : {}))) return false;
  const rows = await env.OBA_DB.prepare(`
    SELECT manager_key, may_grant_allow, may_grant_deny
    FROM crew_grant_authorities
    WHERE crew_user_id = ?
      AND permission_key = ?
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR datetime(expires_at) > CURRENT_TIMESTAMP)
  `).bind(Number(crewSession.crewUserId), String(permissionKey)).all();
  return (rows.results || []).some(row => {
    const authorityManager = crewAccessContextValue(row.manager_key);
    const requestedManager = crewAccessContextValue(managerKey);
    if (authorityManager !== null && authorityManager !== requestedManager) return false;
    return effect === 'deny' ? Number(row.may_grant_deny) === 1 : Number(row.may_grant_allow) === 1;
  });
}

function normalizeCrewAccessScope(body = {}) {
  return {
    managerKey: crewAccessContextValue(body.managerKey),
    recordType: crewAccessContextValue(body.recordType),
    recordId: crewAccessContextValue(body.recordId),
    sectionKey: crewAccessContextValue(body.sectionKey),
    actionKey: crewAccessContextValue(body.actionKey)
  };
}

function validCrewAccessScope(scope) {
  if (scope.recordId && !scope.recordType) return false;
  if ((scope.sectionKey || scope.actionKey) && (!scope.recordType || !scope.recordId)) return false;
  if (scope.actionKey && !scope.sectionKey) return false;
  return true;
}


/* =========================================
   REVIEWS SYSTEM HELPERS
========================================= */

const REVIEW_STATUSES = new Set(['rough','final','verified','published','trash']);
const REVIEW_TYPES = new Set(['business','cookie']);
const REVIEW_SOURCES = new Set(['google','hotplate','other']);

const REVIEW_COOKIE_CATALOG = [
  ['OBA-001','Brown Butter Bliss','brown-butter-bliss'],
  ['OBA-002','The Marble Cookie','the-marble-cookie'],
  ['OBA-003','Biscoff Lava Crunch','biscoff-lava-crunch'],
  ['OBA-004','Birthday Bash','birthday-bash'],
  ['OBA-005','Berry Bliss Cheesecake','berry-bliss-cheesecake'],
  ['OBA-006','Midnight Mocha','midnight-mocha'],
  ['OBA-007','PB Classic','pb-classic'],
  ['OBA-008','Safari Snacks','safari-snacks'],
  ['OBA-009','Maple Bacon Goodness','maple-bacon-goodness'],
  ['OBA-010','Cherry Float Sandwich Cookie','cherry-float-sandwich-cookie'],
  ['OBA-011','Plain Jane','plain-jane'],
  ['OBA-012','Red Velvet Dream','red-velvet-dream'],
  ['OBA-013','Stars & Sprinkles','stars-and-sprinkles'],
  ['OBA-014','Loaded Monster','loaded-monster'],
  ['OBA-015','Campfire Crunch','campfire-crunch'],
  ['OBA-016','Peanut Campfire Crunch','peanut-campfire-crunch'],
  ['OBA-017','Chocolate Cosmo','chocolate-cosmo'],
  ['OBA-018','Twilight Marble','twilight-marble'],
  ['OBA-019','Salted Caramel Bliss','salted-caramel-bliss'],
  ['OBA-020',"Cinna’ Cookie Swirl",'cinna-cookie-swirl'],
  ['OBA-021','Spiced Cocoa','spiced-cocoa'],
  ['OBA-022','Pumpkin Butter Bliss','pumpkin-butter-bliss'],
  ['OBA-023','Plain Maple','plain-maple'],
  ['OBA-024','Brown Butter Pecan','brown-butter-pecan'],
  ['OBA-025','SD Classic','sd-classic']
].map(([cookieId,name,slug]) => ({cookieId,name,slug}));
const REVIEW_COOKIE_ID_SET = new Set(REVIEW_COOKIE_CATALOG.map(item => item.cookieId));

function reviewJson(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function reviewRowToPublicShape(row) {
  return {
    reviewId: row.review_id,
    reviewerName: row.reviewer_name,
    rating: Number(row.rating),
    reviewType: row.review_type,
    originalReviewText: row.original_review_text,
    reviewDate: row.review_date,
    source: row.source,
    sourceUrl: row.source_url,
    status: row.status,
    featuredPriority: Number(row.featured_priority || 0),
    internalNotes: row.internal_notes,
    accessScope: row.access_scope || 'shared',
    importedBy: row.imported_by_name || null,
    importedByUserId: row.imported_by_crew_user_id ? Number(row.imported_by_crew_user_id) : null,
    importedAt: row.imported_at,
    updatedBy: row.updated_by_name || null,
    updatedAt: row.updated_at,
    finalizedBy: row.finalized_by_name || null,
    finalizedByUserId: row.finalized_by_crew_user_id ? Number(row.finalized_by_crew_user_id) : null,
    finalizedAt: row.finalized_at,
    verifiedBy: row.verified_by_name || null,
    verifiedAt: row.verified_at,
    publishedBy: row.published_by_name || null,
    publishedAt: row.published_at,
    trashedAt: row.trashed_at,
    recordVersion: Number(row.record_version || 1),
    cookieIds: reviewJson(row.cookie_ids_json, []),
    cookieNames: reviewJson(row.cookie_names_json, []),
    imagePaths: reviewJson(row.image_paths_json, [])
  };
}

async function recordReviewAudit(env, {reviewId, action, actorId, fromStatus = null, toStatus = null, beforeData = null, afterData = null, note = null}) {
  await env.OBA_DB.prepare(`
    INSERT INTO review_audit_events (
      review_id, action, performed_by_crew_user_id, from_status, to_status,
      before_data, after_data, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    reviewId, action, actorId, fromStatus, toStatus,
    beforeData ? JSON.stringify(beforeData) : null,
    afterData ? JSON.stringify(afterData) : null,
    note || null
  ).run();
}

function normalizeReviewInput(body) {
  const rating = Number(body?.rating);
  const reviewType = String(body?.reviewType || '').trim().toLowerCase();
  const source = String(body?.source || '').trim().toLowerCase();
  const cookieIds = Array.from(new Set((Array.isArray(body?.cookieIds) ? body.cookieIds : [])
    .map(value => String(value || '').trim().toUpperCase()).filter(Boolean)));
  const imagePaths = Array.from(new Set((Array.isArray(body?.imagePaths) ? body.imagePaths : [])
    .map(value => String(value || '').trim()).filter(Boolean)));
  return {
    reviewerName: cleanContactText(body?.reviewerName, 120),
    rating: Number.isInteger(rating) ? rating : null,
    reviewType,
    originalReviewText: cleanContactText(body?.originalReviewText, 8000) || null,
    reviewDate: cleanContactText(body?.reviewDate, 10),
    source,
    sourceUrl: cleanContactText(body?.sourceUrl, 1000) || null,
    featuredPriority: Math.max(0, Math.min(100, Number(body?.featuredPriority || 0) || 0)),
    internalNotes: cleanContactText(body?.internalNotes, 4000) || null,
    cookieIds,
    imagePaths
  };
}

function validateReviewForFinal(input) {
  const errors = [];
  if (!input.reviewerName) errors.push('Reviewer name is required.');
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) errors.push('Rating must be from 1 to 5.');
  if (!REVIEW_TYPES.has(input.reviewType)) errors.push('Choose a valid review type.');
  if (!REVIEW_SOURCES.has(input.source)) errors.push('Choose a valid review source.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.reviewDate || '')) errors.push('A valid review date is required.');
  else if (new Date(`${input.reviewDate}T23:59:59Z`).getTime() > Date.now()) errors.push('Review date cannot be in the future.');
  if ((input.source === 'google' || input.source === 'hotplate') && !input.sourceUrl) errors.push('Source URL is required for Google and Hotplate reviews.');
  if (input.sourceUrl) {
    try { const u = new URL(input.sourceUrl); if (!['http:','https:'].includes(u.protocol)) throw new Error(); }
    catch { errors.push('Source URL must be a valid http(s) URL.'); }
  }
  for (const cookieId of input.cookieIds) if (!REVIEW_COOKIE_ID_SET.has(cookieId)) errors.push(`Unknown Cookie ID: ${cookieId}.`);
  if (input.imagePaths.length > 6) errors.push('A review can have up to 6 photos.');
  for (const path of input.imagePaths) if (!/^images\/reviews\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp|gif)$/i.test(path)) errors.push(`Invalid review photo path: ${path}. Use an existing images/reviews/ image asset.`);
  if (input.reviewType === 'cookie' && input.cookieIds.length === 0) errors.push('Cookie reviews must be linked to at least one cookie.');
  if (input.reviewType === 'business' && input.cookieIds.length > 0) errors.push('General OBA reviews cannot have cookie links. Reclassify it as a Cookie review.');
  return errors;
}

async function loadReviewRecord(env, reviewId) {
  return env.OBA_DB.prepare(`
    SELECT r.*,
      trim(coalesce(i.first_name,'') || ' ' || coalesce(i.last_name,'')) AS imported_by_name,
      trim(coalesce(u.first_name,'') || ' ' || coalesce(u.last_name,'')) AS updated_by_name,
      trim(coalesce(f.first_name,'') || ' ' || coalesce(f.last_name,'')) AS finalized_by_name,
      trim(coalesce(v.first_name,'') || ' ' || coalesce(v.last_name,'')) AS verified_by_name,
      trim(coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'')) AS published_by_name,
      (SELECT json_group_array(cookie_id) FROM review_cookie_links l WHERE l.review_id=r.review_id) AS cookie_ids_json,
      NULL AS cookie_names_json,
      (SELECT json_group_array(image_path) FROM (SELECT image_path FROM review_images ri WHERE ri.review_id=r.review_id ORDER BY sort_order, review_image_id)) AS image_paths_json
    FROM reviews r
    LEFT JOIN crew_users i ON i.crew_user_id=r.imported_by_crew_user_id
    LEFT JOIN crew_users u ON u.crew_user_id=r.updated_by_crew_user_id
    LEFT JOIN crew_users f ON f.crew_user_id=r.finalized_by_crew_user_id
    LEFT JOIN crew_users v ON v.crew_user_id=r.verified_by_crew_user_id
    LEFT JOIN crew_users p ON p.crew_user_id=r.published_by_crew_user_id
    WHERE r.review_id=? LIMIT 1
  `).bind(reviewId).first();
}

function reviewCanSeeRecord(crewSession, row) {
  // Working access controls who may act on a review, not whether Crew members
  // with Reviews access may see active organizational records.
  return Boolean(row);
}

function reviewCanChangeAccess(crewSession, row) {
  const role = String(crewSession.role || '').toLowerCase();
  const actorId = Number(crewSession.crewUserId);
  return role === 'owner' || role === 'manager' || Number(row?.imported_by_crew_user_id) === actorId;
}

function reviewCanEditActive(crewSession, permissions, row) {
  const role = String(crewSession.role || '').toLowerCase();
  const actorId = Number(crewSession.crewUserId);
  if (role === 'owner') return true;
  if (!row || row.status === 'trash' || !reviewCanSeeRecord(crewSession,row)) return false;
  const shared = row.access_scope === 'shared';
  if (row.status === 'rough') return Number(row.imported_by_crew_user_id) === actorId || permissions['reviews.edit_any_rough'] === true || shared;
  if (row.status === 'final') return Number(row.finalized_by_crew_user_id) === actorId || permissions['reviews.edit_final'] === true || (shared && permissions['reviews.finalize'] === true);
  if (row.status === 'verified') return permissions['reviews.edit_verified'] === true;
  if (row.status === 'published') return permissions['reviews.edit_published'] === true;
  return false;
}

async function replaceReviewCookieLinks(env, reviewId, cookieIds, actorId) {
  const existing = await env.OBA_DB.prepare(`SELECT cookie_id FROM review_cookie_links WHERE review_id=? ORDER BY cookie_id`).bind(reviewId).all();
  const before = (existing.results || []).map(row => row.cookie_id);
  const next = Array.from(new Set(cookieIds)).sort();
  if (JSON.stringify(before) === JSON.stringify(next)) return false;
  const statements = [env.OBA_DB.prepare(`DELETE FROM review_cookie_links WHERE review_id=?`).bind(reviewId)];
  for (const cookieId of next) statements.push(env.OBA_DB.prepare(`INSERT INTO review_cookie_links(review_id,cookie_id,created_by_crew_user_id) VALUES(?,?,?)`).bind(reviewId,cookieId,actorId));
  await env.OBA_DB.batch(statements);
  return true;
}

async function replaceReviewImages(env, reviewId, imagePaths, actorId) {
  const existing = await env.OBA_DB.prepare(`SELECT image_path FROM review_images WHERE review_id=? ORDER BY sort_order, review_image_id`).bind(reviewId).all();
  const before = (existing.results || []).map(row => row.image_path);
  const next = Array.from(new Set(imagePaths));
  if (JSON.stringify(before) === JSON.stringify(next)) return false;
  const statements = [env.OBA_DB.prepare(`DELETE FROM review_images WHERE review_id=?`).bind(reviewId)];
  next.forEach((imagePath,index)=>statements.push(env.OBA_DB.prepare(`INSERT INTO review_images(review_id,image_path,sort_order,created_by_crew_user_id) VALUES(?,?,?,?)`).bind(reviewId,imagePath,index,actorId)));
  await env.OBA_DB.batch(statements);
  return true;
}

function normalizeReviewDuplicateText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

async function reviewDuplicateWarnings(env, input, excludeReviewId = null) {
  const warnings = [];
  // Hotplate exposes reviews from a shared storefront/review page rather than
  // individual review permalinks, so the same Hotplate URL may legitimately
  // belong to many reviews. Keep exact-URL duplicate protection for sources
  // where the URL identifies a specific review (for example Google).
  if (input.sourceUrl && input.source !== 'hotplate') {
    const exact = await env.OBA_DB.prepare(`SELECT review_id FROM reviews WHERE source_url=? AND status!='trash' AND (? IS NULL OR review_id!=?) LIMIT 1`).bind(input.sourceUrl, excludeReviewId, excludeReviewId).first();
    if (exact) warnings.push({severity:'error',code:'exact_source_url',message:`This source URL is already attached to ${exact.review_id}.`,reviewId:exact.review_id});
  }
  if (input.reviewerName && input.rating && input.reviewDate && input.source) {
    const candidates = await env.OBA_DB.prepare(`SELECT review_id, original_review_text FROM reviews WHERE lower(reviewer_name)=lower(?) AND rating=? AND review_date=? AND source=? AND status!='trash' AND (? IS NULL OR review_id!=?) ORDER BY review_id LIMIT 10`).bind(input.reviewerName,input.rating,input.reviewDate,input.source,excludeReviewId,excludeReviewId).all();
    const incomingText = normalizeReviewDuplicateText(input.originalReviewText);
    const rows = candidates.results || [];
    const likely = rows.find(row => incomingText && normalizeReviewDuplicateText(row.original_review_text) === incomingText) || rows[0];
    if (likely && !warnings.some(w=>w.reviewId===likely.review_id)) {
      warnings.push({severity:'warning',code:'possible_duplicate',message:`Possible duplicate of ${likely.review_id}. Review the existing record before continuing.`,reviewId:likely.review_id});
    }
  }
  return warnings;
}


/* =========================================
   LONGNECK ACCOUNT HELPERS
========================================= */

const LONGNECK_SESSION_COOKIE = 'oba_longneck_session';
const LONGNECK_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const LONGNECK_TOKEN_TTL_MINUTES = 30;
const LONGNECK_ALLOWED_ORIGIN = 'https://ollysbakedassortments.com';

function normalizeLongneckEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeLongneckUsername(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/^@/, '') : '';
}

function validLongneckUsername(value) {
  return /^[a-z0-9][a-z0-9._-]{2,23}$/.test(value || '');
}

function validLongneckPassword(value) {
  return typeof value === 'string' && value.length >= 10 && value.length <= 128;
}

function createLongneckSessionCookie(token) {
  return [
    `${LONGNECK_SESSION_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${LONGNECK_SESSION_TTL_SECONDS}`,
    'HttpOnly', 'Secure', 'SameSite=Strict'
  ].join('; ');
}

function expireLongneckSessionCookie() {
  return [`${LONGNECK_SESSION_COOKIE}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'Secure', 'SameSite=Strict'].join('; ');
}

function getLongneckToken(request) {
  const token = parseCookies(request)[LONGNECK_SESSION_COOKIE];
  return typeof token === 'string' && token ? token : null;
}

async function getLongneckSession(request, env) {
  const token = getLongneckToken(request);
  if (!token) return null;
  const tokenHash = await hashCrewSessionToken(token);
  const row = await env.OBA_DB.prepare(`
    SELECT s.session_id, s.longneck_id, s.expires_at,
           l.email, l.first_name, l.last_name, l.display_name, l.username,
           l.status, l.email_verified_at, l.avatar_key, l.marketing_email, l.marketing_sms
    FROM longneck_sessions s
    JOIN longnecks l ON l.longneck_id=s.longneck_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL
      AND datetime(s.expires_at)>datetime('now') AND l.status='active'
    LIMIT 1
  `).bind(tokenHash).first();
  if (!row) return null;
  await env.OBA_DB.prepare(`UPDATE longneck_sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE session_id=?`).bind(row.session_id).run();
  return {
    sessionId: row.session_id, longneckId: row.longneck_id, email: row.email,
    firstName: row.first_name, lastName: row.last_name, displayName: row.display_name,
    username: row.username, status: row.status, emailVerified: !!row.email_verified_at,
    avatarKey: row.avatar_key || 'olly', marketingEmail: !!row.marketing_email,
    marketingSms: !!row.marketing_sms, expiresAt: row.expires_at
  };
}

async function requireLongneckSession(request, env, corsHeaders) {
  const session = await getLongneckSession(request, env);
  if (session) return { session };
  return { response: Response.json({ok:false, authenticated:false, error:'Please sign in to continue.'}, {status:401, headers:{...corsHeaders,'Cache-Control':'no-store'}}) };
}

async function longneckChipBalance(env, longneckId) {
  const row = await env.OBA_DB.prepare(`SELECT COALESCE(SUM(amount),0) AS balance FROM longneck_chip_ledger WHERE longneck_id=?`).bind(longneckId).first();
  return Number(row?.balance || 0);
}

async function longneckMembership(env, longneckId) {
  const row = await env.OBA_DB.prepare(`
    SELECT tier,status,started_at,current_period_start,current_period_end,cancel_at_period_end,created_at,updated_at
    FROM longneck_memberships WHERE longneck_id=? LIMIT 1
  `).bind(longneckId).first();
  return row ? {
    tier: row.tier || 'longneck', status: row.status || 'inactive',
    startedAt: row.started_at || null, currentPeriodStart: row.current_period_start || null,
    currentPeriodEnd: row.current_period_end || null, cancelAtPeriodEnd: !!row.cancel_at_period_end
  } : { tier:'longneck', status:'inactive', startedAt:null, currentPeriodStart:null, currentPeriodEnd:null, cancelAtPeriodEnd:false };
}

async function longneckSummary(env, longneckId) {
  const [chips, faves, adventures, moments, membership] = await Promise.all([
    longneckChipBalance(env,longneckId),
    env.OBA_DB.prepare(`SELECT COUNT(*) AS n FROM longneck_faves WHERE longneck_id=?`).bind(longneckId).first(),
    env.OBA_DB.prepare(`SELECT COUNT(*) AS n FROM longneck_event_checkins WHERE longneck_id=?`).bind(longneckId).first(),
    env.OBA_DB.prepare(`SELECT COUNT(*) AS n FROM longneck_moments WHERE longneck_id=? AND moderation_status='approved'`).bind(longneckId).first(),
    longneckMembership(env,longneckId)
  ]);
  return { chips, faves:Number(faves?.n||0), adventures:Number(adventures?.n||0), moments:Number(moments?.n||0), membership };
}

function longneckPublicUser(session) {
  return {
    longneckId: session.longneckId, email: session.email, firstName: session.firstName,
    lastName: session.lastName, displayName: session.displayName, username: session.username,
    avatarKey: session.avatarKey, emailVerified: session.emailVerified,
    marketingEmail: session.marketingEmail, marketingSms: session.marketingSms
  };
}

async function issueLongneckEmailToken(env, longneckId, purpose) {
  const raw = createCrewSessionToken();
  const hash = await hashCrewSessionToken(raw);
  const tokenId = crypto.randomUUID();
  await env.OBA_DB.prepare(`
    INSERT INTO longneck_email_tokens(token_id,longneck_id,purpose,token_hash,expires_at)
    VALUES(?,?,?,?,datetime('now','+${LONGNECK_TOKEN_TTL_MINUTES} minutes'))
  `).bind(tokenId,longneckId,purpose,hash).run();
  return raw;
}

async function sendLongneckAccountEmail(env, {to, firstName, purpose, token}) {
  const isVerify = purpose === 'verify';
  const path = isVerify ? '/my-oba/verify-email.html' : '/my-oba/reset-password.html';
  const action = isVerify ? 'Verify my email' : 'Reset my password';
  const url = `https://ollysbakedassortments.com${path}?token=${encodeURIComponent(token)}`;
  await sendOBAEmail(env, {
    to, subject: isVerify ? 'Verify your OBA Longneck account' : 'Reset your OBA Longneck password',
    text: `Hi ${firstName || 'Longneck'},\n\n${action}: ${url}\n\nThis link expires in ${LONGNECK_TOKEN_TTL_MINUTES} minutes.`,
    html: `<div style="font-family:Arial,sans-serif;color:#33271f"><h2>${isVerify ? 'Welcome to the herd.' : 'Password reset requested.'}</h2><p>Hi ${escapeContactHtml(firstName || 'Longneck')},</p><p><a href="${url}">${action}</a></p><p>This link expires in ${LONGNECK_TOKEN_TTL_MINUTES} minutes.</p></div>`
  });
}

function longneckOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  return !origin || origin === LONGNECK_ALLOWED_ORIGIN;
}

// Phase 3 lifecycle clock: compare event-local calendar dates without relying on UTC midnight.
function adventureLocalDate(instant) {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);
}
function adventureEventDayReached(row, now = new Date()) {
  const start = new Date(row.starts_at);
  return Number.isFinite(start.getTime()) && adventureLocalDate(now) >= adventureLocalDate(start);
}
function adventureLiveWindowReached(row, now = new Date()) {
  const start = new Date(row.starts_at);
  return Number.isFinite(start.getTime()) && now.getTime() >= start.getTime() - 60 * 60 * 1000;
}
async function advanceAdventureByClock(env, row, next) {
  const eventId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const reason = 'Scheduled lifecycle transition';
  // D1 batch executes as one transaction. changes() guards the history insert
  // against a stale concurrent scheduler run; the audit follows that event.
  const results = await env.OBA_DB.batch([
    env.OBA_DB.prepare("UPDATE adventures SET lifecycle_status=?,actual_started_at=CASE WHEN ?='live' THEN COALESCE(actual_started_at,CURRENT_TIMESTAMP) ELSE actual_started_at END,updated_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND lifecycle_status=?")
      .bind(next,next,row.adventure_id,row.lifecycle_status),
    env.OBA_DB.prepare("INSERT INTO adventure_status_history(status_event_id,adventure_id,previous_status,new_status,actor_type,actor_id,reason) SELECT ?,?,?,?,?,?,? WHERE changes()>0")
      .bind(eventId,row.adventure_id,row.lifecycle_status,next,'system',null,reason),
    env.OBA_DB.prepare("INSERT INTO canonical_audit_events(audit_event_id,object_type,object_id,actor_type,actor_id,action,reason,previous_state_json,new_state_json,metadata_json) SELECT ?,'adventure',?,'system',NULL,'lifecycle_changed',?,?,?,NULL WHERE EXISTS (SELECT 1 FROM adventure_status_history WHERE status_event_id=?)")
      .bind(auditId,row.adventure_id,reason,JSON.stringify({status:row.lifecycle_status}),JSON.stringify({status:next}),eventId)
  ]);
  return Number(results[0]?.meta?.changes || 0) > 0;
}


/* Phase 4B: tokens are random, hashed at rest, and verified only by the Worker. */
const adventureToken=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
async function adventureTokenHash(token){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
const adventureCheckinOpen=(a,c)=>a?.lifecycle_status==='live'&&!Number(c?.paused)&&!c?.ended_at&&(!c?.extended_until||Date.parse(c.extended_until)>Date.now());

export default {
  async scheduled(event, env, ctx) {
    // Requires an hourly (or more frequent) Cloudflare Cron Trigger configured on this Worker.
    const now=new Date();
    const rows=await env.OBA_DB.prepare("SELECT adventure_id,lifecycle_status,starts_at FROM adventures WHERE lifecycle_status IN ('upcoming','event_day') ORDER BY starts_at ASC LIMIT 500").all();
    const failures=[];
    for(const row of rows.results||[]) {
      try {
        if(row.lifecycle_status==='upcoming' && adventureEventDayReached(row,now)) {
          const changed=await advanceAdventureByClock(env,row,'event_day');
          if(changed) row.lifecycle_status='event_day';
        }
        if(row.lifecycle_status==='event_day' && adventureLiveWindowReached(row,now)) {
          await advanceAdventureByClock(env,row,'live');
        }
      } catch(error) {
        console.error('Adventure lifecycle scheduler failed',row.adventure_id,String(error));
        failures.push(row.adventure_id);
      }
    }
    if(failures.length)throw new Error('Adventure lifecycle scheduler failed for '+failures.length+' record(s); check Worker logs.');
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);


    /* =========================================
       CORS
    ========================================== */

        const corsHeaders = {
      'Access-Control-Allow-Origin':
        'https://ollysbakedassortments.com',
      'Access-Control-Allow-Methods':
        'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type',
      'Access-Control-Allow-Credentials':
        'true',
      'Vary':
        'Origin'
        };


    /* =========================================
       PUBLIC CONTACT FORM
    ========================================== */

    if (url.pathname === '/contact') {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      if (request.method !== 'POST') {
        return Response.json(
          { ok: false, error: 'Method Not Allowed' },
          { status: 405, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      const origin = request.headers.get('Origin');
      if (origin && origin !== 'https://ollysbakedassortments.com') {
        return Response.json(
          { ok: false, error: 'Request origin is not allowed.' },
          { status: 403, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > 20000) {
        return Response.json(
          { ok: false, error: 'This inquiry is too large to submit.' },
          { status: 413, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json(
          { ok: false, error: 'Invalid request.' },
          { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      // Honeypot: silently accept obvious bot submissions without sending mail.
      if (cleanContactText(body?.website, 200)) {
        return Response.json(
          { ok: true },
          { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      const startedAt = Number(body?.formStartedAt || 0);
      if (!Number.isFinite(startedAt) || startedAt <= 0 || Date.now() - startedAt < 1500) {
        return Response.json(
          { ok: false, error: 'Please wait a moment and try submitting again.' },
          { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      const inquiryType = cleanContactText(body?.inquiryType, 80);
      const name = cleanContactText(body?.name, 100);
      const email = cleanContactText(body?.email, 254).toLowerCase();
      const phone = cleanContactText(body?.phone, 30);
      const preferredContact = cleanContactText(body?.preferredContact, 20) || 'Email';
      const message = cleanContactText(body?.message, 4000);

      if (!OBA_CONTACT_TYPES.has(inquiryType)) {
        return Response.json(
          { ok: false, error: 'Please choose a valid request type.' },
          { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      if (!name || !validateContactEmail(email)) {
        return Response.json(
          { ok: false, error: 'Please provide your name and a valid email address.' },
          { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      const allowedFields = [
        ['Phone', phone],
        ['Preferred reply', preferredContact],
        ['Order number', cleanContactText(body?.orderNumber, 80)],
        ['Pickup / delivery date', cleanContactText(body?.orderDate, 30)],
        ['Type of issue', cleanContactText(body?.issue, 80)],
        ['Desired date', cleanContactText(body?.desiredDate, 30)],
        ['Approximate quantity', cleanContactText(body?.quantity, 20)],
        ['Flavor idea / direction', cleanContactText(body?.flavorIdea, 160)],
        ['Toppings / mix-ins', cleanContactText(body?.ingredients, 240)],
        ['Dietary / allergen notes', cleanContactText(body?.allergenNotes, 240)],
        ['Organization / event', cleanContactText(body?.organization, 160)],
        ['Event type', cleanContactText(body?.eventType, 120)],
        ['Proposed event date', cleanContactText(body?.eventDate, 30)],
        ['Proposed event time', cleanContactText(body?.eventTime, 80)],
        ['Event location', cleanContactText(body?.eventLocation, 200)],
        ['Estimated attendance', cleanContactText(body?.attendance, 20)],
        ['Vendor / setup information', cleanContactText(body?.setup, 500)],
        ['Request from OBA', cleanContactText(body?.request, 500)],
        ['Collaboration type', cleanContactText(body?.collabType, 160)],
        ['Proposed date / timeline', cleanContactText(body?.timeline, 120)],
        ['Brief description', cleanContactText(body?.proposal, 600)],
        ['Additional message', message]
      ].filter(([, value]) => value);

      const subject = `[OBA ${inquiryType}] ${name}`;
      const textLines = [
        `OBA website inquiry`,
        `Request type: ${inquiryType}`,
        `Name: ${name}`,
        `Email: ${email}`,
        ...allowedFields.map(([label, value]) => `${label}: ${value}`)
      ];
      const htmlRows = [
        ['Request type', inquiryType],
        ['Name', name],
        ['Email', email],
        ...allowedFields
      ].map(([label, value]) =>
        `<tr><th align="left" style="padding:8px 12px;border-bottom:1px solid #eadfd5;vertical-align:top">${escapeContactHtml(label)}</th><td style="padding:8px 12px;border-bottom:1px solid #eadfd5;white-space:pre-wrap">${escapeContactHtml(value)}</td></tr>`
      ).join('');

      try {
        await sendOBAEmail(env, {
          to: env.OBA_CONTACT_TO || env.OBA_EMAIL_FROM,
          subject,
          text: textLines.join('\n'),
          html: `<div style="font-family:Arial,sans-serif;color:#33271f"><h2>New OBA website inquiry</h2><table style="border-collapse:collapse;width:100%;max-width:760px">${htmlRows}</table><p style="margin-top:18px">Replying to this email will reply to ${escapeContactHtml(name)} at ${escapeContactHtml(email)}.</p></div>`,
          replyTo: email
        });
      } catch (error) {
        console.error('Contact form email delivery failed.', error);
        return Response.json(
          { ok: false, error: 'We could not send your inquiry right now. Please email OBA directly.' },
          { status: 503, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
        );
      }

      return Response.json(
        { ok: true },
        { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
      );
    }



    /* =========================================
       LONGNECK ACCOUNTS / MY OBA
    ========================================== */

    if (url.pathname.startsWith('/longneck/')) {
      if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
      if (!longneckOriginAllowed(request)) return Response.json({ok:false,error:'Forbidden'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});

      if (url.pathname === '/longneck/register' && request.method === 'POST') {
        let body; try { body=await request.json(); } catch { body={}; }
        const email=normalizeLongneckEmail(body.email), username=normalizeLongneckUsername(body.username);
        const firstName=cleanContactText(body.firstName,60), lastName=cleanContactText(body.lastName,60);
        const displayName=cleanContactText(body.displayName,60), password=body.password;
        if (!firstName || !lastName || !displayName || !validateContactEmail(email) || !validLongneckUsername(username) || !validLongneckPassword(password)) {
          return Response.json({ok:false,error:'Complete every required field. Usernames are 3–24 characters; passwords must be at least 10 characters.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        }
        if (body.confirmAdult !== true) return Response.json({ok:false,error:'Longneck Accounts are currently available to guests age 18 and older.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const existing=await env.OBA_DB.prepare(`SELECT longneck_id FROM longnecks WHERE email=? OR username=? LIMIT 1`).bind(email,username).first();
        if (existing) return Response.json({ok:false,error:'That email or username is already connected to a Longneck account.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const id=`LN-${crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase()}`;
        const passwordHash=await hashCrewPassword(password);
        await env.OBA_DB.prepare(`INSERT INTO longnecks(longneck_id,email,password_hash,first_name,last_name,display_name,username,status,avatar_key,adult_confirmed_at) VALUES(?,?,?,?,?,?,?,'active','olly',CURRENT_TIMESTAMP)`).bind(id,email,passwordHash,firstName,lastName,displayName,username).run();
        await env.OBA_DB.prepare(`INSERT INTO longneck_chip_ledger(transaction_id,longneck_id,amount,transaction_type,description) VALUES(?,?,25,'welcome','Welcome to the herd')`).bind(crypto.randomUUID(),id).run();
        const verifyToken=await issueLongneckEmailToken(env,id,'verify');
        try { await sendLongneckAccountEmail(env,{to:email,firstName,purpose:'verify',token:verifyToken}); } catch(e){ console.error('Longneck verification email failed',e); }
        const raw=createCrewSessionToken(), tokenHash=await hashCrewSessionToken(raw), sessionId=crypto.randomUUID();
        await env.OBA_DB.prepare(`INSERT INTO longneck_sessions(session_id,longneck_id,token_hash,expires_at) VALUES(?,?,?,datetime('now','+30 days'))`).bind(sessionId,id,tokenHash).run();
        return Response.json({ok:true,longneckId:id},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store','Set-Cookie':createLongneckSessionCookie(raw)}});
      }

      if (url.pathname === '/longneck/login' && request.method === 'POST') {
        let body; try { body=await request.json(); } catch { body={}; }
        const email=normalizeLongneckEmail(body.email), password=body.password || '';
        const row=await env.OBA_DB.prepare(`SELECT * FROM longnecks WHERE email=? LIMIT 1`).bind(email).first();
        const valid=row && row.status==='active' ? await verifyCrewPassword(password,row.password_hash) : false;
        if (!valid) return Response.json({ok:false,error:'Email or password is incorrect.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const raw=createCrewSessionToken(), hash=await hashCrewSessionToken(raw), sessionId=crypto.randomUUID();
        await env.OBA_DB.prepare(`INSERT INTO longneck_sessions(session_id,longneck_id,token_hash,expires_at) VALUES(?,?,?,datetime('now','+30 days'))`).bind(sessionId,row.longneck_id,hash).run();
        await env.OBA_DB.prepare(`UPDATE longnecks SET last_login_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(row.longneck_id).run();
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store','Set-Cookie':createLongneckSessionCookie(raw)}});
      }

      if (url.pathname === '/longneck/session' && request.method === 'GET') {
        const session=await getLongneckSession(request,env);
        if (!session) return Response.json({ok:true,authenticated:false},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const summary=await longneckSummary(env,session.longneckId);
        return Response.json({ok:true,authenticated:true,user:longneckPublicUser(session),summary},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/logout' && request.method === 'POST') {
        const token=getLongneckToken(request);
        if (token) { const hash=await hashCrewSessionToken(token); await env.OBA_DB.prepare(`UPDATE longneck_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?`).bind(hash).run(); }
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store','Set-Cookie':expireLongneckSessionCookie()}});
      }

      if (url.pathname === '/longneck/logout-all' && request.method === 'POST') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        await env.OBA_DB.prepare(`UPDATE longneck_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE longneck_id=? AND revoked_at IS NULL`).bind(auth.session.longneckId).run();
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store','Set-Cookie':expireLongneckSessionCookie()}});
      }

      if (url.pathname === '/longneck/request-reset' && request.method === 'POST') {
        let body; try{body=await request.json();}catch{body={};}
        const email=normalizeLongneckEmail(body.email); const row=await env.OBA_DB.prepare(`SELECT longneck_id,first_name FROM longnecks WHERE email=? AND status='active' LIMIT 1`).bind(email).first();
        if(row){ const token=await issueLongneckEmailToken(env,row.longneck_id,'reset'); try{await sendLongneckAccountEmail(env,{to:email,firstName:row.first_name,purpose:'reset',token});}catch(e){console.error(e);} }
        return Response.json({ok:true,message:'If that email belongs to an account, a reset link is on the way.'},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if ((url.pathname === '/longneck/verify-email' || url.pathname === '/longneck/reset-password') && request.method === 'POST') {
        let body; try{body=await request.json();}catch{body={};}
        const raw=typeof body.token==='string'?body.token:''; if(!raw)return Response.json({ok:false,error:'This link is invalid.'},{status:400,headers:corsHeaders});
        const hash=await hashCrewSessionToken(raw), purpose=url.pathname.endsWith('verify-email')?'verify':'reset';
        const row=await env.OBA_DB.prepare(`SELECT token_id,longneck_id FROM longneck_email_tokens WHERE token_hash=? AND purpose=? AND used_at IS NULL AND datetime(expires_at)>datetime('now') LIMIT 1`).bind(hash,purpose).first();
        if(!row)return Response.json({ok:false,error:'This link is invalid or has expired.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        if(purpose==='verify') await env.OBA_DB.prepare(`UPDATE longnecks SET email_verified_at=COALESCE(email_verified_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(row.longneck_id).run();
        else { if(!validLongneckPassword(body.password)) return Response.json({ok:false,error:'Use a password with at least 10 characters.'},{status:400,headers:corsHeaders}); const ph=await hashCrewPassword(body.password); await env.OBA_DB.prepare(`UPDATE longnecks SET password_hash=?,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(ph,row.longneck_id).run(); await env.OBA_DB.prepare(`UPDATE longneck_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE longneck_id=? AND revoked_at IS NULL`).bind(row.longneck_id).run(); }
        await env.OBA_DB.prepare(`UPDATE longneck_email_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_id=?`).bind(row.token_id).run();
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/deactivate' && request.method === 'POST') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        let body;try{body=await request.json();}catch{body={};}
        const row=await env.OBA_DB.prepare(`SELECT password_hash FROM longnecks WHERE longneck_id=?`).bind(auth.session.longneckId).first();
        const valid=row ? await verifyCrewPassword(body.password||'',row.password_hash) : false;
        if(!valid)return Response.json({ok:false,error:'Enter your current password to deactivate your account.'},{status:401,headers:corsHeaders});
        await env.OBA_DB.prepare(`UPDATE longnecks SET status='deactivated',display_name='Former Longneck',username='deactivated_'||lower(substr(replace(longneck_id,'-',''),1,16)),marketing_email=0,marketing_sms=0,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(auth.session.longneckId).run();
        await env.OBA_DB.prepare(`UPDATE longneck_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE longneck_id=? AND revoked_at IS NULL`).bind(auth.session.longneckId).run();
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store','Set-Cookie':expireLongneckSessionCookie()}});
      }

      if (url.pathname === '/longneck/profile' && request.method === 'POST') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        let body; try{body=await request.json();}catch{body={};}
        const displayName=cleanContactText(body.displayName,60), username=normalizeLongneckUsername(body.username), avatarKey=cleanContactText(body.avatarKey,30)||'olly';
        if(!displayName||!validLongneckUsername(username))return Response.json({ok:false,error:'Enter a display name and a valid username.'},{status:400,headers:corsHeaders});
        const conflict=await env.OBA_DB.prepare(`SELECT longneck_id FROM longnecks WHERE username=? AND longneck_id!=? LIMIT 1`).bind(username,auth.session.longneckId).first();
        if(conflict)return Response.json({ok:false,error:'That username is already taken.'},{status:409,headers:corsHeaders});
        await env.OBA_DB.prepare(`UPDATE longnecks SET display_name=?,username=?,avatar_key=?,marketing_email=?,marketing_sms=?,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(displayName,username,avatarKey,body.marketingEmail?1:0,body.marketingSms?1:0,auth.session.longneckId).run();
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/chips' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        const result=await env.OBA_DB.prepare(`SELECT transaction_id,amount,transaction_type,description,created_at FROM longneck_chip_ledger WHERE longneck_id=? ORDER BY created_at DESC LIMIT 100`).bind(auth.session.longneckId).all();
        return Response.json({ok:true,balance:await longneckChipBalance(env,auth.session.longneckId),transactions:result.results||[],rewards:[{chips:500,label:'Classic Cookie'},{chips:750,label:'Specialty Cookie'},{chips:1000,label:'Lil Giraffe Pack'},{chips:1750,label:'Tall Giraffe Pack'},{chips:3500,label:'Giraffe Feast'}]},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/faves' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        const result=await env.OBA_DB.prepare(`SELECT cookie_id,cookie_slug,cookie_name,created_at FROM longneck_faves WHERE longneck_id=? ORDER BY created_at DESC`).bind(auth.session.longneckId).all();
        return Response.json({ok:true,faves:result.results||[]},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }
      if (url.pathname === '/longneck/faves/toggle' && request.method === 'POST') {
        const auth=await requireLongneckSession(request,env,corsHeaders); if(auth.response)return auth.response;
        let body;try{body=await request.json();}catch{body={};} const slug=cleanContactText(body.cookieSlug,100),name=cleanContactText(body.cookieName,120),cookieId=cleanContactText(body.cookieId,40)||slug;
        if(!slug||!name)return Response.json({ok:false,error:'Cookie information is required.'},{status:400,headers:corsHeaders});
        const old=await env.OBA_DB.prepare(`SELECT 1 AS yes FROM longneck_faves WHERE longneck_id=? AND cookie_id=?`).bind(auth.session.longneckId,cookieId).first();
        if(old) await env.OBA_DB.prepare(`DELETE FROM longneck_faves WHERE longneck_id=? AND cookie_id=?`).bind(auth.session.longneckId,cookieId).run();
        else await env.OBA_DB.prepare(`INSERT INTO longneck_faves(longneck_id,cookie_id,cookie_slug,cookie_name) VALUES(?,?,?,?)`).bind(auth.session.longneckId,cookieId,slug,name).run();
        return Response.json({ok:true,faved:!old},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/adventures' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders);if(auth.response)return auth.response;
        const result=await env.OBA_DB.prepare(`SELECT aa.adventure_id AS event_id,a.title AS event_name,aa.checked_in_at, a.slug, a.event_type, a.starts_at, a.location_name FROM adventure_attendance aa JOIN adventures a ON a.adventure_id=aa.adventure_id WHERE aa.longneck_id=? AND aa.status='verified' ORDER BY aa.checked_in_at DESC LIMIT 200`).bind(auth.session.longneckId).all();
        return Response.json({ok:true,adventures:result.results||[]},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      // Phase 4A: Passport is a read-only projection of verified canonical attendance.

      // Phase 4B: public credential preview contains no Longneck information.
      if (url.pathname === '/longneck/checkin/preview' && request.method === 'GET') {
        const token=String(url.searchParams.get('token')||'');
        if(!/^[a-f0-9]{64}$/.test(token))return Response.json({ok:false,error:'Invalid check-in code.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const hash=await adventureTokenHash(token);
        const row=await env.OBA_DB.prepare(`SELECT c.credential_id,c.credential_type,c.expires_at,c.revoked_at,c.consumed_at,a.adventure_id,a.title,a.location_name,a.lifecycle_status,x.paused,x.ended_at,x.extended_until FROM adventure_checkin_credentials c JOIN adventures a ON a.adventure_id=c.adventure_id LEFT JOIN adventure_checkin_controls x ON x.adventure_id=a.adventure_id WHERE c.credential_hash=?`).bind(hash).first();
        if(!row||row.revoked_at||row.consumed_at||Date.parse(row.expires_at)<=Date.now()||!adventureCheckinOpen(row,row))return Response.json({ok:false,error:'This check-in code is unavailable or expired.'},{status:410,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        return Response.json({ok:true,adventure:{title:row.title,location:row.location_name},expires_at:row.expires_at},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }
      if (url.pathname === '/longneck/checkin/confirm' && request.method === 'POST') {
        const auth=await requireLongneckSession(request,env,corsHeaders);if(auth.response)return auth.response;
        const data=await request.json().catch(()=>({}));const token=String(data.token||'');
        if(!/^[a-f0-9]{64}$/.test(token))return Response.json({ok:false,error:'Invalid check-in code.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const hash=await adventureTokenHash(token),db=env.OBA_DB;
        const row=await db.prepare(`SELECT c.*,a.lifecycle_status,x.paused,x.ended_at,x.extended_until FROM adventure_checkin_credentials c JOIN adventures a ON a.adventure_id=c.adventure_id LEFT JOIN adventure_checkin_controls x ON x.adventure_id=a.adventure_id WHERE c.credential_hash=?`).bind(hash).first();
        if(!row||row.revoked_at||row.consumed_at||Date.parse(row.expires_at)<=Date.now()||!adventureCheckinOpen(row,row))return Response.json({ok:false,error:'This check-in code is unavailable or expired.'},{status:410,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const ln=auth.session.longneckId;
        const old=await db.prepare('SELECT attendance_id,status FROM adventure_attendance WHERE adventure_id=? AND longneck_id=?').bind(row.adventure_id,ln).first();
        if(old)return Response.json({ok:old.status==='verified',alreadyCheckedIn:old.status==='verified',error:old.status==='verified'?undefined:'Attendance requires Crew review.'},{status:old.status==='verified'?200:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const attendanceId=crypto.randomUUID();let result;
        if(row.credential_type==='assisted_credential'){
          result=await db.batch([
            db.prepare(`UPDATE adventure_checkin_credentials SET consumed_at=CURRENT_TIMESTAMP,consumed_by_longneck_id=? WHERE credential_id=? AND consumed_at IS NULL AND revoked_at IS NULL AND unixepoch(expires_at)>unixepoch('now') AND EXISTS(SELECT 1 FROM adventures a LEFT JOIN adventure_checkin_controls x ON x.adventure_id=a.adventure_id WHERE a.adventure_id=adventure_checkin_credentials.adventure_id AND a.lifecycle_status='live' AND COALESCE(x.paused,0)=0 AND x.ended_at IS NULL AND (x.extended_until IS NULL OR unixepoch(x.extended_until)>unixepoch('now')))`).bind(ln,row.credential_id),
            db.prepare(`INSERT OR IGNORE INTO adventure_attendance(attendance_id,adventure_id,longneck_id,method,credential_id,reward_status) SELECT ?,?,?, 'assisted_credential',?, 'pending' WHERE changes()>0`).bind(attendanceId,row.adventure_id,ln,row.credential_id)
          ]);
        }else{
          result=await db.batch([db.prepare(`INSERT OR IGNORE INTO adventure_attendance(attendance_id,adventure_id,longneck_id,method,credential_id,reward_status) SELECT ?,?,?, 'rotating_qr',NULL,'pending' WHERE EXISTS(SELECT 1 FROM adventure_checkin_credentials c JOIN adventures a ON a.adventure_id=c.adventure_id LEFT JOIN adventure_checkin_controls x ON x.adventure_id=a.adventure_id WHERE c.credential_id=? AND c.revoked_at IS NULL AND unixepoch(c.expires_at)>unixepoch('now') AND a.lifecycle_status='live' AND COALESCE(x.paused,0)=0 AND x.ended_at IS NULL AND (x.extended_until IS NULL OR unixepoch(x.extended_until)>unixepoch('now')))`).bind(attendanceId,row.adventure_id,ln,row.credential_id)]);
        }
        const saved=await db.prepare('SELECT attendance_id,status FROM adventure_attendance WHERE adventure_id=? AND longneck_id=?').bind(row.adventure_id,ln).first();
        if(!saved||saved.status!=='verified')return Response.json({ok:false,error:'Check-in could not be completed. The code may have expired or already been used.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        if(saved.attendance_id===attendanceId)await recordCanonicalAuditEvent(env,{objectType:'adventure',objectId:row.adventure_id,actorType:'longneck',actorId:ln,action:'attendance_verified',newState:{attendance_id:attendanceId,method:row.credential_type}});
        return Response.json({ok:true,alreadyCheckedIn:saved.attendance_id!==attendanceId,attendance_id:saved.attendance_id,reward_status:'pending'},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/passport' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders);if(auth.response)return auth.response;
        const result=await env.OBA_DB.prepare(`SELECT aa.attendance_id,aa.adventure_id,aa.checked_in_at,a.title,a.slug,a.event_type,a.starts_at,a.location_name FROM adventure_attendance aa JOIN adventures a ON a.adventure_id=aa.adventure_id WHERE aa.longneck_id=? AND aa.status='verified' ORDER BY aa.checked_in_at DESC LIMIT 200`).bind(auth.session.longneckId).all();
        return Response.json({ok:true,passport:result.results||[],verifiedCount:(result.results||[]).length},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/membership' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders);if(auth.response)return auth.response;
        return Response.json({ok:true,membership:await longneckMembership(env,auth.session.longneckId)},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if (url.pathname === '/longneck/moments' && request.method === 'GET') {
        const auth=await requireLongneckSession(request,env,corsHeaders);if(auth.response)return auth.response;
        const result=await env.OBA_DB.prepare(`SELECT moment_id,event_id,caption,image_url,moderation_status,created_at FROM longneck_moments WHERE longneck_id=? ORDER BY created_at DESC`).bind(auth.session.longneckId).all();
        return Response.json({ok:true,moments:result.results||[]},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      return Response.json({ok:false,error:'Not Found'},{status:404,headers:corsHeaders});
    }


    /* PHASE 3B: CANONICAL ADVENTURE MANAGER */
    if (url.pathname.startsWith('/crew/adventures')) {
      const headers = {...corsHeaders, 'Cache-Control':'no-store'};
      const send = (data,status=200) => Response.json(data,{status,headers});
      if(request.method==='OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
      if(!['GET','POST'].includes(request.method)) return send({ok:false,error:'Method Not Allowed'},405);
      if(request.method==='POST' && request.headers.get('Origin')!=='https://ollysbakedassortments.com') return send({ok:false,error:'Invalid request origin.'},403);
      const actor=await getCrewSession(request,env);
      if(!actor)return send({ok:false,error:'Unauthorized'},401);
      const path=url.pathname, db=env.OBA_DB;
      const scope=(id=null,sectionKey=null,actionKey=null)=>({managerKey:'adventures',recordType:'adventure',recordId:id,sectionKey,actionKey});
      const permit=async(key,id=null,section=null,action=null)=>hasCrewPermission(env,actor,key,scope(id,section,action));
      const requirePermit=async(key,id=null,section=null,action=null)=>await permit(key,id,section,action)?null:send({ok:false,error:'You do not have permission to perform this action.'},403);
      const body= request.method==='POST' ? await request.json().catch(()=>null):null;
      if(request.method==='POST' && (!body || JSON.stringify(body).length>25000))return send({ok:false,error:'Invalid or oversized request.'},400);
      // Phase 4B-SYNC 1B: Adventure-specific Operator/Lead assignments.
      const ASSIGNMENT_ROLES = Object.freeze({
        setup:['adventures.setup.edit'],inventory:['adventures.inventory.manage'],chips:['adventures.chips.manage'],
        media:['adventures.media.manage'],community:['adventures.community.manage'],relationships:['adventures.relationships.manage'],
        checkin:['adventures.checkin.manage'],recap:['adventures.recap.edit','adventures.recap.submit'],
        updates:['adventures.updates.edit'],lifecycle:['adventures.lifecycle.transition'],
        adventure_lead:['adventures.setup.edit','adventures.inventory.manage','adventures.chips.manage','adventures.media.manage','adventures.community.manage','adventures.relationships.manage'],
        operations_lead:['adventures.checkin.manage','adventures.recap.edit','adventures.recap.submit','adventures.updates.edit','adventures.lifecycle.transition']
      });
      const assignmentType = value => String(value||'').trim().toLowerCase();
      const assignmentManageKey = type => type.endsWith('_lead')?'adventures.assignments.manage_leads':'adventures.assignments.manage_operators';
      if(path==='/crew/adventures/assignments' && request.method==='GET'){
        const adventureId=String(url.searchParams.get('id')||'').trim();
        if(!adventureId)return send({ok:false,error:'Adventure ID required.'},400);
        const exists=await db.prepare('SELECT adventure_id FROM adventures WHERE adventure_id=?').bind(adventureId).first();
        if(!exists)return send({ok:false,error:'Adventure not found.'},404);
        const canManageOperators=await permit('adventures.assignments.manage_operators',adventureId,'crew','manage');
        const canManageLeads=await permit('adventures.assignments.manage_leads',adventureId,'crew','manage');
        const canView=String(actor.role).toLowerCase()!=='crew' && await permit('adventures.view',adventureId,'crew','view');
        const own=await db.prepare("SELECT COUNT(*) AS n FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND status='active' AND datetime(starts_at)<=CURRENT_TIMESTAMP AND (expires_at IS NULL OR datetime(expires_at)>CURRENT_TIMESTAMP)").bind(adventureId,Number(actor.crewUserId)).first();
        if(!canView&&!canManageOperators&&!canManageLeads&&!(await permit('adventures.view',adventureId,'crew','view')))return send({ok:false,error:'Access denied.'},403);
        const rows=await db.prepare('SELECT assignment_id,adventure_id,crew_user_id,assignment_type,status,starts_at,expires_at,granted_by_crew_user_id,revoked_by_crew_user_id,revoked_at,reason,created_at,updated_at FROM adventure_crew_assignments WHERE adventure_id=? ORDER BY created_at DESC LIMIT 300').bind(adventureId).all();
        const crewOptions=(canManageOperators||canManageLeads)?
          (await db.prepare("SELECT crew_user_id,first_name,last_name FROM crew_users WHERE role='crew' AND status='active' ORDER BY first_name,last_name LIMIT 250").all()).results||[]:[];
        return send({ok:true,assignments:(rows.results||[]).filter(r=>canView||canManageOperators||canManageLeads||Number(r.crew_user_id)===Number(actor.crewUserId)).map(r=>({...r,effective_status:r.status==='active'&&r.expires_at&&Date.parse(r.expires_at)<=Date.now()?'expired':r.status})),canManageOperators,canManageLeads,roles:Object.keys(ASSIGNMENT_ROLES),crewOptions});
      }
      if(path==='/crew/adventures/assignments' && request.method==='POST'){
        const adventureId=String(body.adventure_id||'').trim(),operation=String(body.operation||'grant').trim();
        const adventure=await db.prepare('SELECT adventure_id,lifecycle_status FROM adventures WHERE adventure_id=?').bind(adventureId).first();
        if(!adventure)return send({ok:false,error:'Adventure not found.'},404);
        if(operation==='grant'){
          const type=assignmentType(body.assignment_type),userId=Number(body.crew_user_id);
          if(!Object.hasOwn(ASSIGNMENT_ROLES,type)||!Number.isSafeInteger(userId)||userId<=0)return send({ok:false,error:'Invalid assignment type or Crew member.'},400);
          const denied=await requirePermit(assignmentManageKey(type),adventureId,'crew','manage');if(denied)return denied;
          // A supervisor cannot delegate capabilities that their own account lacks.
          // Adventure assignments are never a shortcut around Manager restrictions.
          for (const capability of ASSIGNMENT_ROLES[type]) {
            if (!(await permit(capability,adventureId,'crew','delegate'))) {
              return send({ok:false,error:'You cannot assign a role containing a capability you do not hold.',capability},403);
            }
          }
          const member=await db.prepare('SELECT crew_user_id,role,status FROM crew_users WHERE crew_user_id=?').bind(userId).first();
          if(!member||String(member.role).toLowerCase()!=='crew')return send({ok:false,error:'Assignments may only be granted to Crew accounts.'},400);
          if(String(member.status||'').toLowerCase()!=='active')return send({ok:false,error:'Crew account must be active.'},400);
          if(userId===Number(actor.crewUserId))return send({ok:false,error:'You cannot assign yourself an Adventure role.'},403);
          const rawExpiry=body.expires_at==null||body.expires_at===''?null:String(body.expires_at).trim();
          if(rawExpiry&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(rawExpiry))return send({ok:false,error:'Expiration must include a timezone.'},400);
          const expiry=rawExpiry&&Number.isFinite(Date.parse(rawExpiry))?new Date(rawExpiry).toISOString():null;
          if(rawExpiry&&(!expiry||Date.parse(expiry)<=Date.now()))return send({ok:false,error:'Expiration must be in the future.'},400);
          if(['cancelled','past'].includes(String(adventure.lifecycle_status)))return send({ok:false,error:'Cannot create assignments for a closed Adventure.'},409);
          // Expired rows must leave the partial unique index before a new grant can be issued.
          // Audit the transition in the same D1 transaction as the status update.
          await db.batch([
            db.prepare("INSERT INTO adventure_assignment_events(event_id,assignment_id,adventure_id,actor_crew_user_id,event_type,details) SELECT lower(hex(randomblob(16))),assignment_id,adventure_id,?,'expired',json_object('assignment_type',assignment_type,'crew_user_id',crew_user_id) FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND assignment_type=? AND status='active' AND expires_at IS NOT NULL AND datetime(expires_at)<=CURRENT_TIMESTAMP").bind(Number(actor.crewUserId),adventureId,userId,type),
            db.prepare("UPDATE adventure_crew_assignments SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND crew_user_id=? AND assignment_type=? AND status='active' AND expires_at IS NOT NULL AND datetime(expires_at)<=CURRENT_TIMESTAMP").bind(adventureId,userId,type)
          ]);
          const existing=await db.prepare("SELECT assignment_id FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND assignment_type=? AND status='active'").bind(adventureId,userId,type).first();
          if(existing)return send({ok:false,error:'An active assignment already exists.',assignment_id:existing.assignment_id},409);
          const assignmentId=crypto.randomUUID(),reason=String(body.reason||'').trim().slice(0,500);
          try {
            await db.batch([
              db.prepare('INSERT INTO adventure_crew_assignments(assignment_id,adventure_id,crew_user_id,assignment_type,status,expires_at,granted_by_crew_user_id,reason) VALUES(?,?,?,?,?,?,?,?)').bind(assignmentId,adventureId,userId,type,'active',expiry,Number(actor.crewUserId),reason||null),
              db.prepare('INSERT INTO adventure_assignment_events(event_id,assignment_id,adventure_id,actor_crew_user_id,event_type,details) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),assignmentId,adventureId,Number(actor.crewUserId),'granted',JSON.stringify({assignment_type:type,crew_user_id:userId,expires_at:expiry,reason}))
            ]);
          } catch (error) {
            // A concurrent grant can win after the preflight duplicate check.
            const raced=await db.prepare("SELECT assignment_id FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND assignment_type=? AND status='active'").bind(adventureId,userId,type).first();
            if(raced)return send({ok:false,error:'An active assignment already exists.',assignment_id:raced.assignment_id},409);
            throw error;
          }
          return send({ok:true,assignment_id:assignmentId});
        }
        if(operation==='revoke'){
          const assignmentId=String(body.assignment_id||'').trim(),reason=String(body.reason||'').trim().slice(0,500);
          if(!reason)return send({ok:false,error:'A revocation reason is required.'},400);
          const row=await db.prepare('SELECT * FROM adventure_crew_assignments WHERE assignment_id=? AND adventure_id=?').bind(assignmentId,adventureId).first();
          if(!row)return send({ok:false,error:'Assignment not found.'},404);
          const denied=await requirePermit(assignmentManageKey(row.assignment_type),adventureId,'crew','manage');if(denied)return denied;
          if(row.status!=='active')return send({ok:false,error:'Assignment is no longer active.'},409);
          const results=await db.batch([
            db.prepare("UPDATE adventure_crew_assignments SET status='revoked',revoked_at=CURRENT_TIMESTAMP,revoked_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE assignment_id=? AND status='active' AND (expires_at IS NULL OR datetime(expires_at)>CURRENT_TIMESTAMP)").bind(Number(actor.crewUserId),assignmentId),
            db.prepare("INSERT OR IGNORE INTO adventure_assignment_events(event_id,assignment_id,adventure_id,actor_crew_user_id,event_type,details) SELECT ?,assignment_id,adventure_id,?,'revoked',? FROM adventure_crew_assignments WHERE assignment_id=? AND status='revoked'").bind(crypto.randomUUID(),Number(actor.crewUserId),JSON.stringify({reason}),assignmentId)
          ]);
          if(!results[0]?.meta?.changes)return send({ok:false,error:'Assignment changed; reload.'},409);
          return send({ok:true});
        }
        return send({ok:false,error:'Invalid operation.'},400);
      }
      const id=String(url.searchParams.get('id')||'').trim();
      // Crew's legacy role-level view permission must not expose unassigned Adventures.
      const globalView=String(actor.role).toLowerCase()!=='crew' && await permit('adventures.view');
      // Read access is separate from Adventure-scoped operational assignments.
      const listView=await permit('adventures.view');
      const activeAssignment=async(key)=>{
        if(!key||String(actor.role).toLowerCase()!=='crew')return false;
        const row=await db.prepare("SELECT 1 AS allowed FROM adventure_crew_assignments WHERE adventure_id=? AND crew_user_id=? AND status='active' AND datetime(starts_at)<=CURRENT_TIMESTAMP AND (expires_at IS NULL OR datetime(expires_at)>CURRENT_TIMESTAMP) LIMIT 1").bind(key,Number(actor.crewUserId)).first();
        return !!row;
      };
      const canReadAdventure=async(key)=>listView || ((await activeAssignment(key)) && (await permit('adventures.view',key,'crew','view')));
      if(!globalView && path!=='/crew/adventures' && request.method==='GET' && !(await canReadAdventure(id)))return send({ok:false,error:'Access denied.'},403);
      const fetchOne=async(key)=>db.prepare('SELECT * FROM adventures WHERE adventure_id=?').bind(key).first();
      const history=async(key)=>db.prepare('SELECT * FROM adventure_status_history WHERE adventure_id=? ORDER BY created_at DESC LIMIT 100').bind(key).all();
      const actorId=Number(actor.crewUserId);
      const clean=(v,max=3000)=>String(v??'').trim().slice(0,max);
      const types=['farmers_market','oba_popup','collaboration','special_event'];
      const statuses=['draft','upcoming','event_day','live','recap_pending','past','postponed','rescheduled','cancelled','ended_early'];
      const editable=['title','slug','event_type','summary','description','location_name','location_address','timezone','starts_at','ends_at'];
      const iso=(v)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)&&!Number.isNaN(Date.parse(v))?new Date(v).toISOString():null;
      const recordAudit=async(key,action,before,after,reason=null)=>recordCanonicalAuditEvent(env,{objectType:'adventure',objectId:key,actorId,action,previousState:before,newState:after,reason});

      if(path==='/crew/adventures' && request.method==='GET'){
        const q=clean(url.searchParams.get('q'),100),status=clean(url.searchParams.get('status'),30);
        const where=[],args=[];
        if(q){where.push('(title LIKE ? OR slug LIKE ? OR location_name LIKE ?)');args.push(...Array(3).fill('%'+q.replace(/[\%_]/g,'')+'%'));}
        if(status&&statuses.includes(status)){where.push('lifecycle_status=?');args.push(status);}
        if(!listView){
          where.push("adventure_id IN (SELECT adventure_id FROM adventure_crew_assignments WHERE crew_user_id=? AND status='active' AND datetime(starts_at)<=CURRENT_TIMESTAMP AND (expires_at IS NULL OR datetime(expires_at)>CURRENT_TIMESTAMP))");
          args.push(Number(actor.crewUserId));
        }
        const result=await db.prepare('SELECT * FROM adventures '+(where.length?'WHERE '+where.join(' AND '):'')+' ORDER BY starts_at DESC LIMIT 200').bind(...args).all();
        const visibleAdventures=listView?(result.results||[]):(await Promise.all((result.results||[]).map(async a=>(await canReadAdventure(a.adventure_id))?a:null))).filter(Boolean);
        return send({ok:true,adventures:visibleAdventures,access:{create:await permit('adventures.create'),edit:await permit('adventures.edit'),publish:await permit('adventures.publish')}});
      }
      // Phase 4A: scoped Crew attendance read, no manual attendance mutation.

      // Phase 4B Crew check-in station; publish permission is required for operational mutations.
      if(path==='/crew/adventures/checkin' && request.method==='GET'){
        const a=await fetchOne(id);if(!a)return send({ok:false,error:'Adventure not found.'},404);
        if(!(await permit('adventures.checkin.manage',id,'attendance','manage')))return send({ok:false,error:'Check-in permission required.'},403);
        const control=await db.prepare('SELECT * FROM adventure_checkin_controls WHERE adventure_id=?').bind(id).first();
        const count=await db.prepare("SELECT COUNT(*) AS total FROM adventure_attendance WHERE adventure_id=? AND status='verified'").bind(id).first();
        return send({ok:true,adventure:{adventure_id:id,title:a.title,status:a.lifecycle_status},control:control||{paused:0,ended_at:null,extended_until:null},active:adventureCheckinOpen(a,control),verifiedCount:Number(count?.total||0),canManage:await permit('adventures.checkin.manage',id,'attendance','manage')});
      }
      if(path==='/crew/adventures/checkin/control' && request.method==='POST'){
        const key=clean(body.adventure_id,100),a=await fetchOne(key);if(!a)return send({ok:false,error:'Adventure not found.'},404);
        const denied=await requirePermit('adventures.checkin.manage',key,'attendance','manage');if(denied)return denied;
        const operation=clean(body.operation,30),control=await db.prepare('SELECT * FROM adventure_checkin_controls WHERE adventure_id=?').bind(key).first();
        if(!['pause','resume','rotate','extend','end','issue_assisted','issue_rotating'].includes(operation))return send({ok:false,error:'Unknown operation.'},400);
        if(a.lifecycle_status!=='live'||control?.ended_at)return send({ok:false,error:'Check-in is only available during an active Live Adventure.'},409);
        if(operation==='resume'&&control?.extended_until&&Date.parse(control.extended_until)<=Date.now())return send({ok:false,error:'The check-in extension has expired.'},409);
        if(['pause','resume','end','extend'].includes(operation)){
          const until=operation==='extend'?new Date(Date.now()+Math.min(Math.max(Number(body.minutes)||30,1),180)*60000).toISOString():null;
          await db.prepare(`INSERT INTO adventure_checkin_controls(adventure_id,paused,extended_until,ended_at,updated_by_crew_user_id) VALUES(?,?,?,?,?) ON CONFLICT(adventure_id) DO UPDATE SET paused=excluded.paused,extended_until=COALESCE(excluded.extended_until,adventure_checkin_controls.extended_until),ended_at=COALESCE(excluded.ended_at,adventure_checkin_controls.ended_at),updated_by_crew_user_id=excluded.updated_by_crew_user_id,updated_at=CURRENT_TIMESTAMP`).bind(key,operation==='pause'?1:operation==='resume'?0:Number(control?.paused||0),until,operation==='end'?new Date().toISOString():null,actorId).run();
          if(operation==='end')await db.prepare('UPDATE adventure_checkin_credentials SET revoked_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND revoked_at IS NULL').bind(key).run();
          await recordAudit(key,'checkin_'+operation,null,{extended_until:until,paused:operation==='pause'});return send({ok:true});
        }
        if(control?.paused)return send({ok:false,error:'Check-in is paused.'},409);
        if(operation==='rotate'){
          await db.prepare("UPDATE adventure_checkin_credentials SET revoked_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND credential_type='rotating_qr' AND revoked_at IS NULL").bind(key).run();
          await recordAudit(key,'checkin_rotated',null,{credential_type:'rotating_qr'});return send({ok:true});
        }
        const kind=operation==='issue_assisted'?'assisted_credential':'rotating_qr';
        if(kind==='rotating_qr')await db.prepare("UPDATE adventure_checkin_credentials SET revoked_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND credential_type='rotating_qr' AND revoked_at IS NULL").bind(key).run();
        const token=adventureToken(),hash=await adventureTokenHash(token),expires=new Date(Date.now()+(kind==='rotating_qr'?60:30)*60000).toISOString();
        await db.prepare('INSERT INTO adventure_checkin_credentials(credential_id,adventure_id,credential_hash,credential_type,expires_at,created_by_crew_user_id) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(),key,hash,kind,expires,actorId).run();
        await recordAudit(key,'checkin_credential_issued',null,{credential_type:kind,expires_at:expires});
        return send({ok:true,token,expires_at:expires,credential_type:kind});
      }

      if(path==='/crew/adventures/attendance' && request.method==='GET'){
        if(!id)return send({ok:false,error:'Adventure ID required.'},400);
        const adventure=await fetchOne(id);if(!adventure)return send({ok:false,error:'Adventure not found.'},404);
        if(!(await permit('adventures.checkin.manage',id,'attendance','manage')))return send({ok:false,error:'Check-in permission required.'},403);
        const result=await db.prepare(`SELECT aa.attendance_id,aa.adventure_id,aa.longneck_id,aa.checked_in_at,aa.method,aa.status,aa.reward_status,l.display_name,l.username FROM adventure_attendance aa JOIN longnecks l ON l.longneck_id=aa.longneck_id WHERE aa.adventure_id=? ORDER BY aa.checked_in_at DESC LIMIT 200`).bind(id).all();
        const count=await db.prepare("SELECT COUNT(*) AS total FROM adventure_attendance WHERE adventure_id=? AND status='verified'").bind(id).first();
        return send({ok:true,attendance:result.results||[],verifiedCount:Number(count?.total||0)});
      }
      if(path==='/crew/adventures/detail' && request.method==='GET'){
        if(!id)return send({ok:false,error:'Adventure ID required.'},400);
        const row=await fetchOne(id);if(!row)return send({ok:false,error:'Adventure not found.'},404);
        const canUpdates=globalView || await permit('adventures.updates.edit',id);
        const canRelations=globalView || await permit('adventures.relationships.manage',id);
        const canAudit=await permit('adventures.audit.view',id);
        const updates=canUpdates?await db.prepare('SELECT * FROM adventure_updates WHERE adventure_id=? ORDER BY created_at DESC').bind(id).all():{results:[]};
        const relations=canRelations?await db.prepare('SELECT ar.*,a.title AS related_title FROM adventure_relationships ar JOIN adventures a ON a.adventure_id=ar.related_adventure_id WHERE ar.adventure_id=?').bind(id).all():{results:[]};
        const audits=canAudit?await db.prepare("SELECT ca.*, CASE WHEN ca.actor_type='crew' THEN NULLIF(TRIM(COALESCE(cu.first_name,'') || ' ' || COALESCE(cu.last_name,'')),'') ELSE NULL END AS actor_display_name FROM canonical_audit_events ca LEFT JOIN crew_users cu ON ca.actor_type='crew' AND cu.crew_user_id=CAST(ca.actor_id AS INTEGER) WHERE ca.object_type='adventure' AND ca.object_id=? ORDER BY ca.created_at DESC LIMIT 100").bind(id).all():{results:[]};
        // Assignment events retain their own append-only source table; expose them in both histories.
        const assignmentAudit=canAudit?await db.prepare("SELECT ae.event_id AS audit_event_id,ae.assignment_id,ae.adventure_id,ae.actor_crew_user_id AS actor_id,'crew' AS actor_type,'assignment_' || ae.event_type AS action,ae.details AS metadata_json,ae.created_at,aa.crew_user_id AS target_crew_user_id,aa.assignment_type,CASE WHEN ae.event_type='revoked' THEN 'revoked' WHEN ae.event_type='expired' THEN 'expired' ELSE 'active' END AS assignment_status,NULLIF(TRIM(COALESCE(cu.first_name,'') || ' ' || COALESCE(cu.last_name,'')),'') AS actor_display_name FROM adventure_assignment_events ae LEFT JOIN adventure_crew_assignments aa ON ae.assignment_id=aa.assignment_id LEFT JOIN crew_users cu ON cu.crew_user_id=ae.actor_crew_user_id WHERE ae.adventure_id=? ORDER BY ae.created_at DESC LIMIT 200").bind(id).all():{results:[]};
        return send({ok:true,adventure:row,updates:updates.results||[],relationships:relations.results||[],statusHistory:canAudit?(await history(id)).results||[]:[],audit:audits.results||[],assignmentAudit:assignmentAudit.results||[],access:{edit:await permit('adventures.setup.edit',id),publish:await permit('adventures.lifecycle.transition',id),updates:await permit('adventures.updates.edit',id),recap:await permit('adventures.recap.edit',id),relationships:await permit('adventures.relationships.manage',id)}});
      }
      if(path==='/crew/adventures/save' && request.method==='POST'){
        const key=clean(body.adventure_id,100),old=key?await fetchOne(key):null;
        if(key&&!old)return send({ok:false,error:'Adventure not found.'},404);
        const denied=await requirePermit(old?'adventures.setup.edit':'adventures.create',old?key:null,'details','edit');if(denied)return denied;
        if(old&&['live','past','cancelled'].includes(old.lifecycle_status))return send({ok:false,error:'This Adventure is locked for ordinary edits. Use the appropriate lifecycle or recap action.'},409);
        // Existing records use a changed-field compare-and-swap, never a stale full-form overwrite.
        const changed=old?body.changes:null;
        if(old&&(!changed||typeof changed!=='object'||Array.isArray(changed)||!body.base||typeof body.base!=='object'))return send({ok:false,error:'This form needs a current edit baseline. Refresh and retry; your draft should be preserved.'},428);
        const changedKeys=old?Object.keys(changed):editable;
        if(changedKeys.some(k=>!editable.includes(k)))return send({ok:false,error:'Unknown editable field.'},400);
        if(old&&changedKeys.some(k=>!Object.prototype.hasOwnProperty.call(body.base,k)))return send({ok:false,error:'Missing original field values.'},400);
        if(old&&!changedKeys.length)return send({ok:true,adventure_id:key,unchanged:true});
        const data={...old};
        for(const field of changedKeys){
          const raw=old?changed[field]:body[field];
          data[field]=clean(raw,field==='description'?12000:field==='summary'?600:field==='slug'?120:field==='timezone'?80:field==='title'?180:500);
        }
        data.slug=String(data.slug||'').toLowerCase();
        if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug)||!data.title||!types.includes(data.event_type))return send({ok:false,error:'Valid title, event type and URL slug are required.'},400);
        if(data.timezone!=='America/Los_Angeles')return send({ok:false,error:'Only America/Los_Angeles is supported for this release.'},400);
        data.starts_at=iso(data.starts_at);data.ends_at=iso(data.ends_at);
        if(!data.starts_at||!data.ends_at||data.ends_at<=data.starts_at)return send({ok:false,error:'A valid start and later end time are required.'},400);
        const dup=await db.prepare('SELECT adventure_id FROM adventures WHERE slug=? AND adventure_id<>?').bind(data.slug,key||'').first();if(dup)return send({ok:false,error:'This Adventure URL slug is already in use.'},409);
        const newId=key||crypto.randomUUID();
        if(old){
          const expected=changedKeys.map(k=>k==='starts_at'||k==='ends_at'?iso(body.base[k]):body.base[k]);
          const where=changedKeys.map(k=>k+' IS ?').join(' AND ');
          const result=await db.prepare('UPDATE adventures SET '+changedKeys.map(k=>k+'=?').join(',')+',updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND lifecycle_status=? AND '+where).bind(...changedKeys.map(k=>data[k]||null),actorId,key,old.lifecycle_status,...expected).run();
          if(!result.meta?.changes){const latest=await fetchOne(key);return send({ok:false,error:'Another Crew member updated this Adventure. Your draft has not been saved.',conflict:true,fields:changedKeys.filter(k=>String(latest?.[k]??'')!==String(body.base[k]??'')),latest},409)}
        }else{
          await db.prepare('INSERT INTO adventures(adventure_id,'+editable.join(',')+',created_by_crew_user_id) VALUES ('+Array(editable.length+2).fill('?').join(',')+')').bind(newId,...editable.map(k=>data[k]||null),actorId).run();
        }
        await recordAudit(newId,old?'adventure_updated':'adventure_created',old?Object.fromEntries(changedKeys.map(k=>[k,old[k]])):null,Object.fromEntries(changedKeys.map(k=>[k,data[k]])));
        return send({ok:true,adventure_id:newId});
      }
      if(path==='/crew/adventures/transition' && request.method==='POST'){
        const key=clean(body.adventure_id,100),old=await fetchOne(key);if(!old)return send({ok:false,error:'Adventure not found.'},404);
        const denied=await requirePermit('adventures.lifecycle.transition',key,'lifecycle','transition');if(denied)return denied;
        const next=clean(body.status,30),reason=clean(body.reason,500);
        if(next==='cancelled'){const protectedDenied=await requirePermit('adventures.lifecycle.cancel',key,'lifecycle','cancel');if(protectedDenied)return protectedDenied;}
        const allowed={draft:['upcoming','cancelled'],upcoming:['event_day','live','postponed','rescheduled','cancelled'],event_day:['live','postponed','cancelled'],live:['recap_pending','ended_early'],ended_early:['recap_pending'],recap_pending:['past'],postponed:['upcoming','rescheduled','cancelled'],rescheduled:['upcoming','cancelled'],past:[],cancelled:[]};
        if(!allowed[old.lifecycle_status]?.includes(next))return send({ok:false,error:'Invalid lifecycle transition.'},409);
        // Timing is enforced on the Worker, not merely by Crew UI controls.
        if(next==='event_day'&&!adventureEventDayReached(old))return send({ok:false,error:'Event Day cannot begin before midnight on the scheduled Adventure date (Los Angeles time).'},409);
        if(next==='live'&&!adventureLiveWindowReached(old))return send({ok:false,error:'Live cannot begin earlier than one hour before the scheduled Adventure start.'},409);
        if(next==='live'&&old.lifecycle_status==='upcoming'&&!adventureEventDayReached(old))return send({ok:false,error:'Adventure must reach Event Day before going Live.'},409);
        if(['postponed','rescheduled','cancelled','ended_early'].includes(next)&&!reason)return send({ok:false,error:'A reason is required for this exception.'},400);
        if(next==='past'&&old.recap_status!=='published')return send({ok:false,error:'Publish the recap before archiving this Adventure.'},409);
        if(next==='upcoming'&&(!old.location_name||!old.summary))return send({ok:false,error:'A summary and location are required before publishing.'},400);
        const eventId=crypto.randomUUID();
        await db.batch([db.prepare("UPDATE adventures SET lifecycle_status=?,public_at=CASE WHEN ?='upcoming' THEN COALESCE(public_at,CURRENT_TIMESTAMP) ELSE public_at END,actual_started_at=CASE WHEN ?='live' THEN COALESCE(actual_started_at,CURRENT_TIMESTAMP) ELSE actual_started_at END,actual_ended_at=CASE WHEN ? IN ('recap_pending','ended_early') THEN COALESCE(actual_ended_at,CURRENT_TIMESTAMP) ELSE actual_ended_at END,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE adventure_id=? AND lifecycle_status=?").bind(next,next,next,next,actorId,key,old.lifecycle_status),db.prepare('INSERT INTO adventure_status_history(status_event_id,adventure_id,previous_status,new_status,actor_type,actor_id,reason) VALUES(?,?,?,?,?,?,?)').bind(eventId,key,old.lifecycle_status,next,'crew',String(actorId),reason||null)]);
        await recordAudit(key,'lifecycle_changed',{status:old.lifecycle_status},{status:next},reason);
        return send({ok:true});
      }
      if(path==='/crew/adventures/recap'&&request.method==='POST'){
        const key=clean(body.adventure_id,100),old=await fetchOne(key);if(!old)return send({ok:false,error:'Adventure not found.'},404);
        const requestedRecapState=clean(body.recap_status,30);
        const denied=await requirePermit(requestedRecapState==='published'?'adventures.recap.publish':'adventures.recap.edit',key,'recap','edit');if(denied)return denied;
        if(!['recap_pending','past','ended_early'].includes(old.lifecycle_status))return send({ok:false,error:'Recap editing is available after the Adventure ends.'},409);
        const state=clean(body.recap_status,30),title=clean(body.recap_title,180),content=clean(body.recap_body,12000),crowd=clean(body.crowd_report,40)||null;
        if(!['pending','draft','ready','published'].includes(state)||crowd&&!['quiet_cozy','steady_snacking','longnecks_everywhere','cookie_chaos'].includes(crowd))return send({ok:false,error:'Invalid recap state.'},400);
        if(state==='published'&&(!title||!content))return send({ok:false,error:'Recap title and content required to publish.'},400);
        await db.prepare("UPDATE adventures SET recap_status=?,recap_title=?,recap_body=?,crowd_report=?,recap_published_at=CASE WHEN ?='published' THEN COALESCE(recap_published_at,CURRENT_TIMESTAMP) ELSE NULL END,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE adventure_id=?").bind(state,title,content,crowd,state,actorId,key).run();
        await recordAudit(key,'recap_saved',{recap_status:old.recap_status},{recap_status:state,recap_title:title,crowd_report:crowd});return send({ok:true});
      }
      if(path==='/crew/adventures/update'&&request.method==='POST'){
        const key=clean(body.adventure_id,100),old=await fetchOne(key);if(!old)return send({ok:false,error:'Adventure not found.'},404);
        const denied=await requirePermit(clean(body.status,30)==='published'?'adventures.updates.publish':clean(body.status,30)==='withdrawn'?'adventures.updates.withdraw':'adventures.updates.edit',key,'updates','edit');if(denied)return denied;
        const uid=clean(body.update_id,100),existing=uid?await db.prepare('SELECT * FROM adventure_updates WHERE update_id=? AND adventure_id=?').bind(uid,key).first():null;
        if(uid&&!existing)return send({ok:false,error:'Update not found.'},404);
        const title=clean(body.title,180),content=clean(body.body,5000),state=clean(body.status,30),pinned=body.pinned===true?1:0;
        if(!title||!content||!['draft','published','withdrawn'].includes(state))return send({ok:false,error:'Title, body and valid update status required.'},400);
        if(state==='published'&&!['upcoming','event_day','live','recap_pending','past'].includes(old.lifecycle_status))return send({ok:false,error:'Cannot publish updates for this Adventure status.'},409);
        const updateId=uid||crypto.randomUUID();
        if(existing)await db.prepare("UPDATE adventure_updates SET title=?,body=?,status=?,pinned=?,published_at=CASE WHEN ?='published' THEN COALESCE(published_at,CURRENT_TIMESTAMP) ELSE NULL END,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP WHERE update_id=? AND adventure_id=?").bind(title,content,state,pinned,state,actorId,updateId,key).run();
        else await db.prepare("INSERT INTO adventure_updates(update_id,adventure_id,title,body,status,pinned,published_at,created_by_crew_user_id) VALUES(?,?,?,?,?,?,CASE WHEN ?='published' THEN CURRENT_TIMESTAMP ELSE NULL END,?)").bind(updateId,key,title,content,state,pinned,state,actorId).run();
        await recordAudit(key,existing?'official_update_edited':'official_update_created',existing?{title:existing.title,status:existing.status}:null,{update_id:updateId,title,status:state,pinned});return send({ok:true,update_id:updateId});
      }
      if(path==='/crew/adventures/relationship'&&request.method==='POST'){
        const key=clean(body.adventure_id,100),related=clean(body.related_adventure_id,100),kind=clean(body.relationship_type,40);
        const denied=await requirePermit('adventures.relationships.manage',key,'relationships','edit');if(denied)return denied;
        if(key===related||!['series','follow_up','rescheduled_from','related'].includes(kind)||!await fetchOne(key)||!await fetchOne(related))return send({ok:false,error:'Valid distinct Adventures and relationship type required.'},400);
        if(body.remove===true)await db.prepare('DELETE FROM adventure_relationships WHERE adventure_id=? AND related_adventure_id=? AND relationship_type=?').bind(key,related,kind).run();
        else await db.prepare('INSERT OR IGNORE INTO adventure_relationships(adventure_id,related_adventure_id,relationship_type,created_by_crew_user_id) VALUES(?,?,?,?)').bind(key,related,kind,actorId).run();
        await recordAudit(key,body.remove===true?'relationship_removed':'relationship_added',null,{related_adventure_id:related,relationship_type:kind});return send({ok:true});
      }
      return send({ok:false,error:'Not Found'},404);
    }

    /* =========================================
       CREW — LONGNECK MANAGEMENT / CANONICAL FORM
    ========================================== */
    if (url.pathname.startsWith('/crew/longnecks')) {
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
      const crewSession=await getCrewSession(request,env);
      if(!crewSession)return Response.json({ok:false,error:'Unauthorized'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
      const baseDenial=await requireCrewPermission(env,crewSession,'longnecks.view',{managerKey:'herd'});if(baseDenial)return baseDenial;
      const recordId=cleanContactText(url.searchParams.get('id')||'',40);
      const accessFor=async(id)=>{
        const ctx=(section,action)=>longneckRecordContext(id,section,action);
        return {
          viewPrivate:await hasCrewPermission(env,crewSession,'longnecks.view_private',ctx('identity','view')),
          editIdentity:await hasCrewPermission(env,crewSession,'longnecks.identity_edit',ctx('identity','edit')),
          manageAccount:await hasCrewPermission(env,crewSession,'longnecks.account_manage',ctx('account','manage')),
          managePreferences:await hasCrewPermission(env,crewSession,'longnecks.preferences_manage',ctx('preferences','edit')),
          manageFaves:await hasCrewPermission(env,crewSession,'longnecks.faves_manage',ctx('faves','edit')),
          manageNotes:await hasCrewPermission(env,crewSession,'longnecks.notes_manage',ctx('notes','edit')),
          viewRewards:await hasCrewPermission(env,crewSession,'rewards.view',ctx('rewards','view')),
          adjustRewards:await hasCrewPermission(env,crewSession,'rewards.adjust',ctx('rewards','adjust')),
          manageMembership:await hasCrewPermission(env,crewSession,'longnecks.membership_manage',ctx('membership','edit')),
          viewBulletin:await hasCrewPermission(env,crewSession,'bulletin.view',ctx('communications','view'))
        };
      };

      if(request.method==='GET' && url.pathname==='/crew/longnecks'){
        const q=(url.searchParams.get('q')||'').trim(), like=`%${q}%`;
        const listPrivate=await hasCrewPermission(env,crewSession,'longnecks.view_private',{managerKey:'herd',recordType:'longneck',sectionKey:'identity',actionKey:'view'});
        const listRewards=await hasCrewPermission(env,crewSession,'rewards.view',{managerKey:'herd',recordType:'longneck',sectionKey:'rewards',actionKey:'view'});
        const sql=listPrivate
          ? `SELECT l.longneck_id,l.email,l.first_name,l.last_name,l.display_name,l.username,l.status,l.created_at,l.last_login_at${listRewards?',COALESCE(SUM(c.amount),0) AS chips':''} FROM longnecks l ${listRewards?'LEFT JOIN longneck_chip_ledger c ON c.longneck_id=l.longneck_id':''} WHERE (?='' OR l.email LIKE ? OR l.display_name LIKE ? OR l.username LIKE ? OR l.first_name||' '||l.last_name LIKE ?) GROUP BY l.longneck_id ORDER BY l.created_at DESC LIMIT 250`
          : `SELECT l.longneck_id,l.display_name,l.username,l.status,l.avatar_key,l.created_at${listRewards?',COALESCE(SUM(c.amount),0) AS chips':''} FROM longnecks l ${listRewards?'LEFT JOIN longneck_chip_ledger c ON c.longneck_id=l.longneck_id':''} WHERE (?='' OR l.display_name LIKE ? OR l.username LIKE ?) GROUP BY l.longneck_id ORDER BY l.created_at DESC LIMIT 250`;
        const result=listPrivate?await env.OBA_DB.prepare(sql).bind(q,like,like,like,like).all():await env.OBA_DB.prepare(sql).bind(q,like,like).all();
        return Response.json({ok:true,longnecks:result.results||[],access:{viewPrivate:listPrivate,viewRewards:listRewards}},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='GET' && url.pathname==='/crew/longnecks/detail'){
        const id=recordId;if(!id)return Response.json({ok:false,error:'Longneck is required.'},{status:400,headers:corsHeaders});
        const access=await accessFor(id);
        const fields=access.viewPrivate?`longneck_id,email,first_name,last_name,display_name,username,status,avatar_key,email_verified_at,marketing_email,marketing_sms,created_at,updated_at,last_login_at`:`longneck_id,display_name,username,status,avatar_key,created_at,updated_at`;
        const row=await env.OBA_DB.prepare(`SELECT ${fields} FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!row)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});
        const [membership,ledger,faves,prefs,notes,audit]=await Promise.all([
          (access.viewPrivate||access.manageMembership)?longneckMembership(env,id):null,
          access.viewRewards?env.OBA_DB.prepare(`SELECT transaction_id,amount,transaction_type,description,created_by_crew_user_id,created_at FROM longneck_chip_ledger WHERE longneck_id=? ORDER BY created_at DESC LIMIT 75`).bind(id).all():Promise.resolve({results:[]}),
          env.OBA_DB.prepare(`SELECT cookie_id,cookie_slug,cookie_name,created_at FROM longneck_faves WHERE longneck_id=? ORDER BY created_at DESC`).bind(id).all(),
          env.OBA_DB.prepare(`SELECT notification_style,weekly_drops,new_flavors,cookie_watch,bertha_open,markets_events,bulletin_email,updated_by_type,updated_by_id,updated_at FROM longneck_notification_preferences WHERE longneck_id=? LIMIT 1`).bind(id).first(),
          access.manageNotes?env.OBA_DB.prepare(`SELECT note_id,note_text,created_by_crew_user_id,created_at FROM longneck_crew_notes WHERE longneck_id=? ORDER BY created_at DESC LIMIT 50`).bind(id).all():Promise.resolve({results:[]}),
          env.OBA_DB.prepare(`SELECT audit_event_id,actor_type,actor_id,action,reason,previous_state_json,new_state_json,metadata_json,created_at FROM canonical_audit_events WHERE object_type='longneck' AND object_id=? ORDER BY created_at DESC LIMIT 100`).bind(id).all()
        ]);
        return Response.json({ok:true,longneck:row,membership,chips:access.viewRewards?await longneckChipBalance(env,id):null,ledger:ledger.results||[],faves:faves.results||[],preferences:prefs||{notification_style:'1-star',weekly_drops:1,new_flavors:1,cookie_watch:0,bertha_open:0,markets_events:0,bulletin_email:0},notes:notes.results||[],history:audit.results||[],access},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && !hasAllowedCrewOrigin(request))return Response.json({ok:false,error:'Forbidden'},{status:403,headers:corsHeaders});

      if(request.method==='POST' && url.pathname==='/crew/longnecks/identity'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),reason=cleanContactText(body.reason,500);
        const denial=await requireCrewPermission(env,crewSession,'longnecks.identity_edit',longneckRecordContext(id,'identity','edit'));if(denial)return denial;
        if(!reason||!(await verifyCrewReauthentication(env,crewSession,body.password)))return Response.json({ok:false,error:'Current Crew password and a correction reason are required.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
        const current=await env.OBA_DB.prepare(`SELECT email,first_name,last_name,display_name,username,avatar_key,email_verified_at FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!current)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});
        const next={email:cleanContactText(body.email,254).toLowerCase(),first_name:cleanContactText(body.firstName,80),last_name:cleanContactText(body.lastName,80),display_name:cleanContactText(body.displayName,80),username:cleanContactText(body.username,40).replace(/^@/,'').toLowerCase(),avatar_key:cleanContactText(body.avatarKey,40)||'olly'};
        if(!validateContactEmail(next.email)||!next.first_name||!next.last_name||!next.display_name||!/^[a-z0-9._-]{3,40}$/.test(next.username))return Response.json({ok:false,error:'Enter valid identity fields and a username using letters, numbers, dots, underscores, or hyphens.'},{status:400,headers:corsHeaders});
        const duplicate=await env.OBA_DB.prepare(`SELECT longneck_id FROM longnecks WHERE (lower(email)=? OR lower(username)=?) AND longneck_id<>? LIMIT 1`).bind(next.email,next.username,id).first();if(duplicate)return Response.json({ok:false,error:'That email or username is already in use.'},{status:409,headers:corsHeaders});
        const emailChanged=String(current.email||'').toLowerCase()!==next.email;
        await env.OBA_DB.prepare(`UPDATE longnecks SET email=?,first_name=?,last_name=?,display_name=?,username=?,avatar_key=?,email_verified_at=CASE WHEN ? THEN NULL ELSE email_verified_at END,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(next.email,next.first_name,next.last_name,next.display_name,next.username,next.avatar_key,emailChanged?1:0,id).run();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'identity_corrected',reason,previousState:current,newState:{...next,email_verified_at:emailChanged?null:current.email_verified_at},metadata:{reauthenticated:true,emailVerificationReset:emailChanged}});
        return Response.json({ok:true,emailVerificationReset:emailChanged},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/account-status'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),reason=cleanContactText(body.reason,500),status=cleanContactText(body.status,20).toLowerCase();
        const denial=await requireCrewPermission(env,crewSession,'longnecks.account_manage',longneckRecordContext(id,'account','manage'));if(denial)return denial;
        if(!['active','deactivated'].includes(status)||!reason||!(await verifyCrewReauthentication(env,crewSession,body.password)))return Response.json({ok:false,error:'A valid status, current Crew password, and reason are required.'},{status:403,headers:corsHeaders});
        const current=await env.OBA_DB.prepare(`SELECT status FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!current)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});
        await env.OBA_DB.prepare(`UPDATE longnecks SET status=?,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(status,id).run();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'account_status_changed',reason,previousState:current,newState:{status},metadata:{reauthenticated:true}});
        return Response.json({ok:true,status},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/preferences'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),reason=cleanContactText(body.reason,500);
        const denial=await requireCrewPermission(env,crewSession,'longnecks.preferences_manage',longneckRecordContext(id,'preferences','edit'));if(denial)return denial;
        if(!reason)return Response.json({ok:false,error:'A support reason is required.'},{status:400,headers:corsHeaders});
        const current=await env.OBA_DB.prepare(`SELECT marketing_email,marketing_sms FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!current)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});
        const marketingEmail=body.marketingEmail?1:0,marketingSms=body.marketingSms?1:0;
        if((marketingEmail&&!Number(current.marketing_email))||(marketingSms&&!Number(current.marketing_sms)))return Response.json({ok:false,error:'Cookie Crew may record an opt-out, but a Longneck must personally provide new marketing opt-in consent.'},{status:409,headers:corsHeaders});
        await env.OBA_DB.prepare(`UPDATE longnecks SET marketing_email=?,marketing_sms=?,updated_at=CURRENT_TIMESTAMP WHERE longneck_id=?`).bind(marketingEmail,marketingSms,id).run();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'communication_consent_corrected',reason,previousState:current,newState:{marketing_email:marketingEmail,marketing_sms:marketingSms},metadata:{source:'crew_support',optInProhibited:true}});
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/notification-preferences'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),reason=cleanContactText(body.reason,500),style=cleanContactText(body.notificationStyle,20).toLowerCase();
        const denial=await requireCrewPermission(env,crewSession,'longnecks.preferences_manage',longneckRecordContext(id,'preferences','edit'));if(denial)return denial;
        if(!reason||!['1-star','3-star','5-star'].includes(style))return Response.json({ok:false,error:'Choose a notification style and provide a support reason.'},{status:400,headers:corsHeaders});
        const prior=await env.OBA_DB.prepare(`SELECT * FROM longneck_notification_preferences WHERE longneck_id=?`).bind(id).first();
        const vals=['weeklyDrops','newFlavors','cookieWatch','berthaOpen','marketsEvents','bulletinEmail'].map(k=>body[k]?1:0);
        await env.OBA_DB.prepare(`INSERT INTO longneck_notification_preferences(longneck_id,notification_style,weekly_drops,new_flavors,cookie_watch,bertha_open,markets_events,bulletin_email,updated_by_type,updated_by_id,updated_at) VALUES(?,?,?,?,?,?,?,?, 'crew',?,CURRENT_TIMESTAMP) ON CONFLICT(longneck_id) DO UPDATE SET notification_style=excluded.notification_style,weekly_drops=excluded.weekly_drops,new_flavors=excluded.new_flavors,cookie_watch=excluded.cookie_watch,bertha_open=excluded.bertha_open,markets_events=excluded.markets_events,bulletin_email=excluded.bulletin_email,updated_by_type='crew',updated_by_id=excluded.updated_by_id,updated_at=CURRENT_TIMESTAMP`).bind(id,style,...vals,String(crewSession.crewUserId)).run();
        const next=await env.OBA_DB.prepare(`SELECT notification_style,weekly_drops,new_flavors,cookie_watch,bertha_open,markets_events,bulletin_email,updated_by_type,updated_by_id,updated_at FROM longneck_notification_preferences WHERE longneck_id=?`).bind(id).first();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'notification_preferences_corrected',reason,previousState:prior,newState:next,metadata:{source:'crew_support'}});
        return Response.json({ok:true,preferences:next},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/faves'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),reason=cleanContactText(body.reason,500),cookieId=cleanContactText(body.cookieId,80),cookieSlug=cleanContactText(body.cookieSlug,80),cookieName=cleanContactText(body.cookieName,120),action=cleanContactText(body.action,20).toLowerCase();
        const denial=await requireCrewPermission(env,crewSession,'longnecks.faves_manage',longneckRecordContext(id,'faves','edit'));if(denial)return denial;
        if(!reason||!cookieId||!['add','remove'].includes(action))return Response.json({ok:false,error:'Favorite, action, and support reason are required.'},{status:400,headers:corsHeaders});
        const prior=await env.OBA_DB.prepare(`SELECT cookie_id,cookie_slug,cookie_name FROM longneck_faves WHERE longneck_id=? AND cookie_id=?`).bind(id,cookieId).first();
        if(action==='remove')await env.OBA_DB.prepare(`DELETE FROM longneck_faves WHERE longneck_id=? AND cookie_id=?`).bind(id,cookieId).run();
        else await env.OBA_DB.prepare(`INSERT INTO longneck_faves(longneck_id,cookie_id,cookie_slug,cookie_name) VALUES(?,?,?,?) ON CONFLICT(longneck_id,cookie_id) DO UPDATE SET cookie_slug=excluded.cookie_slug,cookie_name=excluded.cookie_name`).bind(id,cookieId,cookieSlug,cookieName).run();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:`fave_${action}ed`,reason,previousState:prior,newState:action==='add'?{cookie_id:cookieId,cookie_slug:cookieSlug,cookie_name:cookieName}:null,metadata:{source:'crew_support'}});
        return Response.json({ok:true},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/note'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),note=cleanContactText(body.note,1500);
        const denial=await requireCrewPermission(env,crewSession,'longnecks.notes_manage',longneckRecordContext(id,'notes','edit'));if(denial)return denial;
        if(!note)return Response.json({ok:false,error:'Enter an internal Crew note.'},{status:400,headers:corsHeaders});const noteId=crypto.randomUUID();
        await env.OBA_DB.prepare(`INSERT INTO longneck_crew_notes(note_id,longneck_id,note_text,created_by_crew_user_id) VALUES(?,?,?,?)`).bind(noteId,id,note,Number(crewSession.crewUserId)).run();
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'crew_note_added',reason:'Internal Crew note added',newState:{noteId}});
        return Response.json({ok:true,noteId},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/chips'){
        let body;try{body=await request.json();}catch{body={};}const amount=Number(body.amount),id=cleanContactText(body.longneckId,40),note=cleanContactText(body.note,300);
        const denial=await requireCrewPermission(env,crewSession,'rewards.adjust',longneckRecordContext(id,'rewards','adjust'));if(denial)return denial;
        if(!id||!Number.isInteger(amount)||amount===0||Math.abs(amount)>10000||!note)return Response.json({ok:false,error:'Longneck, whole-chip adjustment, and reason are required.'},{status:400,headers:corsHeaders});
        const exists=await env.OBA_DB.prepare(`SELECT longneck_id FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!exists)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});const transactionId=crypto.randomUUID();
        await env.OBA_DB.prepare(`INSERT INTO longneck_chip_ledger(transaction_id,longneck_id,amount,transaction_type,description,created_by_crew_user_id) VALUES(?,?,?,'crew_adjustment',?,?)`).bind(transactionId,id,amount,note,crewSession.crewUserId).run();
        await recordCrewSecurityEvent(env,{eventType:'longneck_chip_adjusted',crewUserId:Number(crewSession.crewUserId),details:{longneckId:id,transactionId,amount,reason:note}});
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'chip_adjustment_recorded',reason:note,newState:{transactionId,amount},metadata:{appendOnly:true}});
        return Response.json({ok:true,balance:await longneckChipBalance(env,id)},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }

      if(request.method==='POST' && url.pathname==='/crew/longnecks/membership'){
        let body;try{body=await request.json();}catch{body={};}const id=cleanContactText(body.longneckId,40),tier=cleanContactText(body.tier,20).toLowerCase(),status=cleanContactText(body.status,20).toLowerCase(),reason=cleanContactText(body.reason,500);
        const denial=await requireCrewPermission(env,crewSession,'longnecks.membership_manage',longneckRecordContext(id,'membership','edit'));if(denial)return denial;
        if(!id||!reason||!['longneck','gold','platinum'].includes(tier)||!['inactive','active','paused','canceled'].includes(status))return Response.json({ok:false,error:'Choose a valid membership tier/status and provide a reason.'},{status:400,headers:corsHeaders});
        const exists=await env.OBA_DB.prepare(`SELECT longneck_id FROM longnecks WHERE longneck_id=?`).bind(id).first();if(!exists)return Response.json({ok:false,error:'Longneck not found.'},{status:404,headers:corsHeaders});const previous=await longneckMembership(env,id);
        await env.OBA_DB.prepare(`INSERT INTO longneck_memberships(longneck_id,tier,status,started_at,updated_at) VALUES(?,?,?,CASE WHEN ?='active' THEN CURRENT_TIMESTAMP ELSE NULL END,CURRENT_TIMESTAMP) ON CONFLICT(longneck_id) DO UPDATE SET tier=excluded.tier,status=excluded.status,started_at=CASE WHEN excluded.status='active' THEN COALESCE(longneck_memberships.started_at,CURRENT_TIMESTAMP) ELSE longneck_memberships.started_at END,updated_at=CURRENT_TIMESTAMP`).bind(id,tier,status,status).run();
        const membership=await longneckMembership(env,id);
        await recordCrewSecurityEvent(env,{eventType:'longneck_membership_changed',crewUserId:Number(crewSession.crewUserId),details:{longneckId:id,previous,next:membership,reason}});
        await recordCanonicalAuditEvent(env,{objectType:'longneck',objectId:id,actorId:Number(crewSession.crewUserId),action:'membership_changed',reason,previousState:previous,newState:membership});
        return Response.json({ok:true,membership},{headers:{...corsHeaders,'Cache-Control':'no-store'}});
      }
    }

    /* =========================================
       STRICT ORIGIN FOR CREW STATE CHANGES
    ========================================== */

    if (
      request.method !== 'OPTIONS' &&
      requiresStrictCrewOrigin(
        url.pathname,
        request.method
      ) &&
      !hasAllowedCrewOrigin(request)
    ) {
      return Response.json(
        {
          ok: false,
          error: 'Forbidden'
        },
        {
          status: 403,
          headers: {
            ...corsHeaders,
            'Cache-Control': 'no-store'
          }
        }
      );
    }

    /* =========================================
       CREW LOGIN
    ========================================== */

    if (url.pathname === '/crew/login') {

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders
        });
      }

      if (request.method !== 'POST') {
        return Response.json(
          {
            ok: false,
            error: 'Method Not Allowed'
          },
          {
            status: 405,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }

      let body;

      try {
        body = await request.json();
      } catch {
        return Response.json(
          {
            ok: false,
            error: 'Invalid request.'
          },
          {
            status: 400,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }

      const email =
        typeof body?.email === 'string'
          ? body.email.trim().toLowerCase()
          : '';

      const password =
        typeof body?.password === 'string'
          ? body.password
          : '';

      if (!email || !password) {
        return Response.json(
          {
            ok: false,
            error: 'Email and password are required.'
          },
          {
            status: 400,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }


      /* =========================================
         CREW LOGIN RATE LIMIT
      ========================================== */

      const ipHash =
        await hashCrewLoginIp(request);

      const recentEmailFailures =
        await env.OBA_DB
          .prepare(`
            SELECT COUNT(*) AS failure_count

            FROM crew_login_attempts

            WHERE
              successful = 0
              AND email = ?
              AND attempted_at >=
                datetime(
                  'now',
                  '-' || ? || ' minutes'
                )
          `)
          .bind(
            email,
            CREW_LOGIN_WINDOW_MINUTES
          )
          .first();

      const emailFailureCount =
        Number(
          recentEmailFailures?.failure_count ?? 0
        );


      let ipFailureCount = 0;

      if (ipHash) {
        const recentIpFailures =
          await env.OBA_DB
            .prepare(`
              SELECT COUNT(*) AS failure_count

              FROM crew_login_attempts

              WHERE
                successful = 0
                AND ip_hash = ?
                AND attempted_at >=
                  datetime(
                    'now',
                    '-' || ? || ' minutes'
                  )
            `)
            .bind(
              ipHash,
              CREW_LOGIN_WINDOW_MINUTES
            )
            .first();

        ipFailureCount =
          Number(
            recentIpFailures?.failure_count ?? 0
          );
      }


      if (
        emailFailureCount >=
          CREW_LOGIN_MAX_EMAIL_FAILURES ||
        ipFailureCount >=
          CREW_LOGIN_MAX_IP_FAILURES
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Too many login attempts. Please try again later.'
          },
          {
            status: 429,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store',
              'Retry-After':
                String(
                  CREW_LOGIN_WINDOW_MINUTES * 60
                )
            }
          }
        );
      }

      const crewUser =
        await env.OBA_DB
          .prepare(`
            SELECT
              crew_user_id,
              email,
              password_hash,
              first_name,
              last_name,
              role,
              status

            FROM crew_users

            WHERE email = ?

            LIMIT 1
          `)
          .bind(email)
          .first();

      const passwordValid =
        crewUser &&
        crewUser.status === 'active'
          ? await verifyCrewPassword(
              password,
              crewUser.password_hash
            )
          : false;

      if (!passwordValid) {

        await env.OBA_DB
          .prepare(`
            INSERT INTO crew_login_attempts (
              email,
              ip_hash,
              successful
            )
            VALUES (?, ?, 0)
          `)
          .bind(
            email,
            ipHash
          )
          .run();

        return Response.json(
          {
            ok: false,
            error: 'Invalid email or password.'
          },
          {
            status: 401,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }

      /* =========================================
         RECORD SUCCESSFUL LOGIN
      ========================================== */

      await env.OBA_DB
        .prepare(`
          INSERT INTO crew_login_attempts (
            email,
            ip_hash,
            successful
          )
          VALUES (?, ?, 1)
        `)
        .bind(
          email,
          ipHash
        )
        .run();


      const sessionToken =
        createCrewSessionToken();

      const tokenHash =
        await hashCrewSessionToken(
          sessionToken
        );

      const sessionId =
        crypto.randomUUID();

      const expiresAt =
        getCrewSessionExpiry();


      /* =========================================
         ENFORCE ONE ACTIVE SESSION PER CREW USER
      ========================================== */

      await env.OBA_DB.batch([

        env.OBA_DB
          .prepare(`
            UPDATE crew_sessions

            SET
              revoked_at = CURRENT_TIMESTAMP

            WHERE crew_user_id = ?
              AND revoked_at IS NULL
          `)
          .bind(
            crewUser.crew_user_id
          ),


        env.OBA_DB
          .prepare(`
            INSERT INTO crew_sessions (
              session_id,
              crew_user_id,
              token_hash,
              expires_at
            )
            VALUES (?, ?, ?, ?)
          `)
          .bind(
            sessionId,
            crewUser.crew_user_id,
            tokenHash,
            expiresAt
          ),


        env.OBA_DB
          .prepare(`
            UPDATE crew_users

            SET
              last_login_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP

            WHERE crew_user_id = ?
          `)
          .bind(
            crewUser.crew_user_id
          )

      ]);

      const effectivePermissions =
        await getCrewEffectivePermissions(
          env,
          {
            crewUserId: Number(crewUser.crew_user_id),
            role: crewUser.role
          }
        );

      return Response.json(
        {
          ok: true,
          authenticated: true,

          user: {
            crewUserId:
              Number(crewUser.crew_user_id),

            email:
              crewUser.email,

            firstName:
              crewUser.first_name,

            lastName:
              crewUser.last_name,

            role:
              crewUser.role,

            effectivePermissions
          },

          session: {
            expiresAt
          }
        },
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Cache-Control': 'no-store',
            'Set-Cookie':
              createCrewSessionCookie(
                sessionToken
              )
          }
        }
      );
    }

    /* =========================================
       CREW SESSION STATUS
    ========================================== */

    if (url.pathname === '/crew/session') {

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders
        });
      }

      if (request.method !== 'GET') {
        return Response.json(
          {
            ok: false,
            error: 'Method Not Allowed'
          },
          {
            status: 405,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }

      const crewSession =
        await getCrewSession(
          request,
          env
        );

      if (!crewSession) {
        return Response.json(
          {
            ok: false,
            authenticated: false
          },
          {
            status: 401,
            headers: {
              ...corsHeaders,
              'Cache-Control': 'no-store'
            }
          }
        );
      }

      const effectivePermissions =
        await getCrewEffectivePermissions(
          env,
          crewSession
        );

      return Response.json(
        {
          ok: true,
          authenticated: true,

          user: {
            crewUserId:
              crewSession.crewUserId,

            email:
              crewSession.email,

            firstName:
              crewSession.firstName,

            lastName:
              crewSession.lastName,

            role:
              crewSession.role,

            effectivePermissions
          },

          session: {
            expiresAt:
              crewSession.expiresAt
          }
        },
        {
          status: 200,
          headers: {
            ...corsHeaders,
            'Cache-Control': 'no-store'
          }
        }
      );
    }
    
/* =========================================
   CREW LOGOUT
========================================= */

if (url.pathname === '/crew/logout') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const token =
    getCrewSessionTokenFromRequest(
      request
    );

  if (token) {
    const tokenHash =
      await hashCrewSessionToken(token);

    await env.OBA_DB
      .prepare(`
        UPDATE crew_sessions
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE token_hash = ?
          AND revoked_at IS NULL
      `)
      .bind(tokenHash)
      .run();
  }

  return Response.json(
    {
      ok: true,
      authenticated: false
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',
        'Set-Cookie':
          createExpiredCrewSessionCookie()
      }
    }
    );
}


/* =========================================
   CREW CHANGE PASSWORD
========================================= */

if (url.pathname === '/crew/change-password') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     PARSE REQUEST
  ========================================== */

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      {
        ok: false,
        error: 'Invalid request.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  const currentPassword =
    typeof body?.currentPassword === 'string'
      ? body.currentPassword
      : '';

  const newPassword =
    typeof body?.newPassword === 'string'
      ? body.newPassword
      : '';


  if (!currentPassword || !newPassword) {
    return Response.json(
      {
        ok: false,
        error:
          'Current password and new password are required.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  if (newPassword.length < 12) {
    return Response.json(
      {
        ok: false,
        error:
          'New password must be at least 12 characters.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     LOAD CURRENT PASSWORD HASH
  ========================================== */

  const crewUser =
    await env.OBA_DB
      .prepare(`
        SELECT
          crew_user_id,
          password_hash,
          status

        FROM crew_users

        WHERE crew_user_id = ?

        LIMIT 1
      `)
      .bind(
        crewSession.crewUserId
      )
      .first();


  if (
    !crewUser ||
    crewUser.status !== 'active'
  ) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     VERIFY CURRENT PASSWORD
  ========================================== */

  const currentPasswordValid =
    await verifyCrewPassword(
      currentPassword,
      crewUser.password_hash
    );

  if (!currentPasswordValid) {
    return Response.json(
      {
        ok: false,
        error: 'Current password is incorrect.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     PREVENT PASSWORD REUSE
  ========================================== */

  const samePassword =
    await verifyCrewPassword(
      newPassword,
      crewUser.password_hash
    );

  if (samePassword) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType:
          'password_reset_password_reuse_blocked',
        crewUserId:
          Number(resetRecord.crew_user_id),
        resetId:
          resetRecord.reset_id,
        ipHash:
          await hashCrewLoginIp(request)
      }
    );

    return Response.json(
      {
        ok: false,
        error:
          'New password must be different from the current password.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     HASH NEW PASSWORD
  ========================================== */

  let newPasswordHash;

  try {
    newPasswordHash =
      await hashCrewPassword(
        newPassword
      );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to update password.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     UPDATE PASSWORD + REVOKE ALL SESSIONS
  ========================================== */

  try {

    await env.OBA_DB.batch([

      env.OBA_DB
        .prepare(`
          UPDATE crew_users

          SET
            password_hash = ?,
            updated_at = CURRENT_TIMESTAMP

          WHERE crew_user_id = ?
            AND status = 'active'
        `)
        .bind(
          newPasswordHash,
          crewSession.crewUserId
        ),

      env.OBA_DB
        .prepare(`
          UPDATE crew_sessions

          SET
            revoked_at = CURRENT_TIMESTAMP

          WHERE crew_user_id = ?
            AND revoked_at IS NULL
        `)
        .bind(
          crewSession.crewUserId
        )

    ]);

  } catch (error) {

    console.error(
      'Crew password change failed:',
      error
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to update password.'
      },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     PASSWORD CHANGED
  ========================================== */

  return Response.json(
    {
      ok: true,
      passwordChanged: true,
      authenticated: false
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',

        'Set-Cookie':
          createExpiredCrewSessionCookie()
      }
    }
  );
}


/* =========================================
   CREW BACKUP RECOVERY EMAIL — REQUEST
========================================= */

if (url.pathname === '/crew/recovery-email/request') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const crewSession =
    await getCrewSession(request, env);

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Invalid request.' },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const recoveryEmail =
    typeof body?.recoveryEmail === 'string'
      ? body.recoveryEmail.trim().toLowerCase()
      : '';

  const currentPassword =
    typeof body?.currentPassword === 'string'
      ? body.currentPassword
      : '';

  if (!recoveryEmail || !currentPassword) {
    return Response.json(
      {
        ok: false,
        error:
          'Backup recovery email and current password are required.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const basicEmailPattern =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (
    recoveryEmail.length > 254 ||
    !basicEmailPattern.test(recoveryEmail)
  ) {
    return Response.json(
      {
        ok: false,
        error: 'Enter a valid backup recovery email.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const crewUser =
    await env.OBA_DB
      .prepare(`
        SELECT
          crew_user_id,
          email,
          password_hash,
          status
        FROM crew_users
        WHERE crew_user_id = ?
        LIMIT 1
      `)
      .bind(crewSession.crewUserId)
      .first();

  if (!crewUser || crewUser.status !== 'active') {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const currentPasswordValid =
    await verifyCrewPassword(
      currentPassword,
      crewUser.password_hash
    );

  if (!currentPasswordValid) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType:
          'recovery_email_verification_denied',
        crewUserId:
          Number(crewUser.crew_user_id),
        ipHash:
          await hashCrewLoginIp(request),
        details: { reason: 'invalid_password' }
      }
    );

    return Response.json(
      {
        ok: false,
        error: 'Current password is incorrect.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  if (recoveryEmail === String(crewUser.email).toLowerCase()) {
    return Response.json(
      {
        ok: false,
        error:
          'Backup recovery email must be different from the primary Crew email.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const emailInUse =
    await env.OBA_DB
      .prepare(`
        SELECT crew_user_id
        FROM crew_users
        WHERE lower(email) = ?
        UNION
        SELECT crew_user_id
        FROM crew_recovery_emails
        WHERE lower(recovery_email) = ?
        LIMIT 1
      `)
      .bind(recoveryEmail, recoveryEmail)
      .first();

  if (
    emailInUse &&
    Number(emailInUse.crew_user_id) !==
      Number(crewUser.crew_user_id)
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'That email is already associated with another Crew account.'
      },
      {
        status: 409,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const currentRecoveryEmail =
    await env.OBA_DB
      .prepare(`
        SELECT recovery_email, verified_at
        FROM crew_recovery_emails
        WHERE crew_user_id = ?
        LIMIT 1
      `)
      .bind(crewUser.crew_user_id)
      .first();

  if (
    currentRecoveryEmail?.verified_at &&
    String(currentRecoveryEmail.recovery_email).toLowerCase() === recoveryEmail
  ) {
    return Response.json(
      {
        ok: false,
        alreadyVerified: true,
        error: 'That backup recovery email is already verified.'
      },
      {
        status: 409,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const verificationToken =
    createCrewRecoveryEmailVerificationToken();

  const tokenHash =
    await hashCrewRecoveryEmailVerificationToken(
      verificationToken
    );

  const verificationId =
    crypto.randomUUID();

  const expiresAt =
    getCrewRecoveryEmailVerificationExpiry();

  try {
    await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_email_verifications
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(crewUser.crew_user_id),

      env.OBA_DB
        .prepare(`
          INSERT INTO crew_recovery_email_verifications (
            verification_id,
            crew_user_id,
            pending_email,
            token_hash,
            expires_at
          )
          VALUES (?, ?, ?, ?, ?)
        `)
        .bind(
          verificationId,
          crewUser.crew_user_id,
          recoveryEmail,
          tokenHash,
          expiresAt
        )
    ]);
  } catch (error) {
    console.error(
      'Crew recovery email verification creation failed:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to start backup email verification.'
      },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const verificationUrl =
    'https://ollysbakedassortments.com/crew/account.html' +
    '?verifyRecoveryEmail=' +
    encodeURIComponent(verificationToken);

  try {
    await sendOBAEmail(
      env,
      {
        to: recoveryEmail,
        subject:
          'Verify your OBA Cookie Crew recovery email',
        text: [
          'OBA Cookie Crew recovery email verification',
          '',
          'This email address was added as a backup recovery address for an OBA Cookie Crew account.',
          '',
          'Verify this address using the secure link below:',
          verificationUrl,
          '',
          `This link expires in ${CREW_RECOVERY_EMAIL_VERIFICATION_TTL_MINUTES} minutes and can only be used once.`,
          '',
          'If you were not expecting this message, you can ignore it.'
        ].join('\n'),
        html: `
          <!doctype html>
          <html>
            <body style="margin:0;padding:0;background:#f7f1e7;font-family:Arial,Helvetica,sans-serif;color:#3a2a20;">
              <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
                <div style="background:#ffffff;border:1px solid #eadfce;border-radius:18px;padding:32px;">
                  <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8b674d;">
                    OBA Cookie Crew
                  </p>
                  <h1 style="margin:0 0 18px;font-size:28px;line-height:1.2;color:#3a2a20;">
                    Verify your recovery email
                  </h1>
                  <p style="margin:0 0 22px;font-size:16px;line-height:1.6;">
                    This address was added as a backup recovery email for an OBA Cookie Crew account.
                  </p>
                  <p style="margin:0 0 24px;">
                    <a href="${verificationUrl}" style="display:inline-block;background:#5b3a29;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:999px;">
                      Verify Recovery Email
                    </a>
                  </p>
                  <p style="margin:0;font-size:14px;line-height:1.6;color:#6d594c;">
                    This link expires in ${CREW_RECOVERY_EMAIL_VERIFICATION_TTL_MINUTES} minutes and can only be used once.
                  </p>
                </div>
              </div>
            </body>
          </html>
        `
      }
    );
  } catch (error) {
    await env.OBA_DB
      .prepare(`
        UPDATE crew_recovery_email_verifications
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE verification_id = ?
          AND used_at IS NULL
      `)
      .bind(verificationId)
      .run();

    console.error(
      'Crew recovery email verification send failed:',
      error
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to send verification email.'
      },
      {
        status: 502,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  await recordCrewSecurityEvent(
    env,
    {
      eventType:
        'recovery_email_verification_sent',
      crewUserId:
        Number(crewUser.crew_user_id),
      ipHash:
        await hashCrewLoginIp(request),
      details: {
        verificationId,
        expiresAt
      }
    }
  );

  return Response.json(
    {
      ok: true,
      verificationPending: true,
      message:
        'Verification instructions were sent to the backup recovery email.'
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store'
      }
    }
  );
}



/* =========================================
   CREW BACKUP RECOVERY EMAIL — STATUS
========================================= */

if (url.pathname === '/crew/recovery-email') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'GET') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const crewSession =
    await getCrewSession(request, env);

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const recoveryEmail =
    await env.OBA_DB
      .prepare(`
        SELECT recovery_email, verified_at, updated_at
        FROM crew_recovery_emails
        WHERE crew_user_id = ?
        LIMIT 1
      `)
      .bind(crewSession.crewUserId)
      .first();

  const pendingVerification =
    await env.OBA_DB
      .prepare(`
        SELECT pending_email, expires_at
        FROM crew_recovery_email_verifications
        WHERE crew_user_id = ?
          AND used_at IS NULL
          AND revoked_at IS NULL
          AND datetime(expires_at) > datetime('now')
        ORDER BY created_at DESC
        LIMIT 1
      `)
      .bind(crewSession.crewUserId)
      .first();

  return Response.json(
    {
      ok: true,
      recoveryEmail: recoveryEmail
        ? {
            email: recoveryEmail.recovery_email,
            verifiedAt: recoveryEmail.verified_at,
            updatedAt: recoveryEmail.updated_at
          }
        : null,
      pendingVerification: pendingVerification
        ? {
            email: pendingVerification.pending_email,
            expiresAt: pendingVerification.expires_at
          }
        : null
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store'
      }
    }
  );
}


/* =========================================
   CREW BACKUP RECOVERY EMAIL — VERIFY
========================================= */

if (url.pathname === '/crew/recovery-email/verify') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const crewSession =
    await getCrewSession(request, env);

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Invalid request.' },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const token =
    typeof body?.token === 'string'
      ? body.token.trim()
      : '';

  if (!token || token.length > 512) {
    return Response.json(
      {
        ok: false,
        error: 'This recovery-email verification link is invalid or has expired.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const tokenHash =
    await hashCrewRecoveryEmailVerificationToken(token);

  const verification =
    await env.OBA_DB
      .prepare(`
        SELECT
          verification_id,
          crew_user_id,
          pending_email,
          expires_at
        FROM crew_recovery_email_verifications
        WHERE token_hash = ?
          AND crew_user_id = ?
          AND used_at IS NULL
          AND revoked_at IS NULL
          AND datetime(expires_at) > datetime('now')
        LIMIT 1
      `)
      .bind(tokenHash, crewSession.crewUserId)
      .first();

  if (!verification) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType: 'recovery_email_verification_failed',
        crewUserId: Number(crewSession.crewUserId),
        ipHash: await hashCrewLoginIp(request),
        details: { reason: 'invalid_or_expired_token' }
      }
    );

    return Response.json(
      {
        ok: false,
        error: 'This recovery-email verification link is invalid or has expired.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const conflictingAccount =
    await env.OBA_DB
      .prepare(`
        SELECT crew_user_id
        FROM crew_users
        WHERE lower(email) = lower(?)
        UNION
        SELECT crew_user_id
        FROM crew_recovery_emails
        WHERE lower(recovery_email) = lower(?)
        LIMIT 1
      `)
      .bind(
        verification.pending_email,
        verification.pending_email
      )
      .first();

  if (
    conflictingAccount &&
    Number(conflictingAccount.crew_user_id) !==
      Number(crewSession.crewUserId)
  ) {
    await env.OBA_DB
      .prepare(`
        UPDATE crew_recovery_email_verifications
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE verification_id = ?
          AND used_at IS NULL
      `)
      .bind(verification.verification_id)
      .run();

    return Response.json(
      {
        ok: false,
        error: 'That email is already associated with another Crew account.'
      },
      {
        status: 409,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  try {
    await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          INSERT INTO crew_recovery_emails (
            crew_user_id,
            recovery_email,
            verified_at,
            updated_at
          )
          VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT(crew_user_id) DO UPDATE SET
            recovery_email = excluded.recovery_email,
            verified_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        `)
        .bind(
          crewSession.crewUserId,
          verification.pending_email
        ),

      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_email_verifications
          SET used_at = CURRENT_TIMESTAMP
          WHERE verification_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
            AND datetime(expires_at) > datetime('now')
        `)
        .bind(verification.verification_id),

      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_email_verifications
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND verification_id <> ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(
          crewSession.crewUserId,
          verification.verification_id
        )
    ]);
  } catch (error) {
    console.error(
      'Crew recovery email verification failed:',
      error
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to verify the backup recovery email.'
      },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  await recordCrewSecurityEvent(
    env,
    {
      eventType: 'recovery_email_verified',
      crewUserId: Number(crewSession.crewUserId),
      ipHash: await hashCrewLoginIp(request),
      details: {
        verificationId: verification.verification_id
      }
    }
  );

  return Response.json(
    {
      ok: true,
      verified: true,
      recoveryEmail: verification.pending_email
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store'
      }
    }
  );
}


/* =========================================
   CREW RECOVERY CODES — AUTHENTICATED
========================================= */

if (url.pathname === '/crew/recovery-codes') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  const crewSession =
    await getCrewSession(request, env);

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  if (request.method === 'GET') {
    const activeCodes =
      await env.OBA_DB
        .prepare(`
          SELECT COUNT(*) AS active_count
          FROM crew_recovery_codes
          WHERE crew_user_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(crewSession.crewUserId)
        .first();

    return Response.json(
      {
        ok: true,
        activeCount:
          Number(activeCodes?.active_count ?? 0)
      },
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Invalid request.' },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const currentPassword =
    typeof body?.currentPassword === 'string'
      ? body.currentPassword
      : '';

  if (!currentPassword) {
    return Response.json(
      { ok: false, error: 'Current password is required.' },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const crewUser =
    await env.OBA_DB
      .prepare(`
        SELECT
          crew_user_id,
          password_hash,
          status
        FROM crew_users
        WHERE crew_user_id = ?
        LIMIT 1
      `)
      .bind(crewSession.crewUserId)
      .first();

  const passwordValid =
    Boolean(
      crewUser &&
      crewUser.status === 'active' &&
      await verifyCrewPassword(
        currentPassword,
        crewUser.password_hash
      )
    );

  if (!passwordValid) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType: 'recovery_codes_generation_denied',
        crewUserId: crewSession.crewUserId,
        ipHash: await hashCrewLoginIp(request)
      }
    );

    return Response.json(
      { ok: false, error: 'Current password is incorrect.' },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const codes = [];
  const rows = [];

  for (let index = 0; index < CREW_RECOVERY_CODE_COUNT; index += 1) {
    const code = createCrewRecoveryCode();
    const codeHash = await hashCrewRecoveryCode(code);

    codes.push(code);
    rows.push({
      recoveryCodeId: crypto.randomUUID(),
      codeHash
    });
  }

  try {
    await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_codes
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(crewSession.crewUserId),

      ...rows.map(row =>
        env.OBA_DB
          .prepare(`
            INSERT INTO crew_recovery_codes (
              recovery_code_id,
              crew_user_id,
              code_hash
            )
            VALUES (?, ?, ?)
          `)
          .bind(
            row.recoveryCodeId,
            crewSession.crewUserId,
            row.codeHash
          )
      )
    ]);
  } catch (error) {
    console.error('Crew recovery code generation failed.', {
      crewUserId: crewSession.crewUserId,
      message:
        error instanceof Error
          ? error.message
          : 'Unknown recovery code error'
    });

    return Response.json(
      { ok: false, error: 'Unable to generate recovery codes.' },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  await recordCrewSecurityEvent(
    env,
    {
      eventType: 'recovery_codes_generated',
      crewUserId: crewSession.crewUserId,
      ipHash: await hashCrewLoginIp(request),
      details: { count: codes.length }
    }
  );

  return Response.json(
    {
      ok: true,
      codes,
      activeCount: codes.length,
      message:
        'Save these recovery codes now. They will not be shown again.'
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store'
      }
    }
  );
}


/* =========================================
   CREW ACCOUNT RECOVERY — RECOVERY CODE
========================================= */

if (url.pathname === '/crew/recover-account') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Invalid request.' },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const email =
    typeof body?.email === 'string'
      ? body.email.trim().toLowerCase()
      : '';

  const recoveryCode =
    typeof body?.recoveryCode === 'string'
      ? body.recoveryCode
      : '';

  const newPassword =
    typeof body?.newPassword === 'string'
      ? body.newPassword
      : '';

  if (!email || !recoveryCode || !newPassword) {
    return Response.json(
      {
        ok: false,
        error: 'Email, recovery code, and new password are required.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  if (newPassword.length < 12) {
    return Response.json(
      {
        ok: false,
        error: 'New password must be at least 12 characters.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const emailHash =
    await hashCrewSecurityValue(email);
  const ipHash =
    await hashCrewLoginIp(request);
  const attemptId =
    crypto.randomUUID();

  try {
    await env.OBA_DB
      .prepare(`
        DELETE FROM crew_recovery_code_attempts
        WHERE attempted_at <
          datetime('now', '-' || ? || ' days')
      `)
      .bind(CREW_RECOVERY_ATTEMPT_RETENTION_DAYS)
      .run();
  } catch (cleanupError) {
    console.error('Crew recovery attempt cleanup failed.', {
      message:
        cleanupError instanceof Error
          ? cleanupError.message
          : 'Unknown cleanup error'
    });
  }

  const emailAttempts =
    await env.OBA_DB
      .prepare(`
        SELECT COUNT(*) AS attempt_count
        FROM crew_recovery_code_attempts
        WHERE email_hash = ?
          AND attempted_at >=
            datetime('now', '-' || ? || ' minutes')
      `)
      .bind(
        emailHash,
        CREW_RECOVERY_RATE_WINDOW_MINUTES
      )
      .first();

  let ipAttemptCount = 0;

  if (ipHash) {
    const ipAttempts =
      await env.OBA_DB
        .prepare(`
          SELECT COUNT(*) AS attempt_count
          FROM crew_recovery_code_attempts
          WHERE ip_hash = ?
            AND attempted_at >=
              datetime('now', '-' || ? || ' minutes')
        `)
        .bind(
          ipHash,
          CREW_RECOVERY_RATE_WINDOW_MINUTES
        )
        .first();

    ipAttemptCount =
      Number(ipAttempts?.attempt_count ?? 0);
  }

  await env.OBA_DB
    .prepare(`
      INSERT INTO crew_recovery_code_attempts (
        attempt_id,
        email_hash,
        ip_hash
      )
      VALUES (?, ?, ?)
    `)
    .bind(attemptId, emailHash, ipHash)
    .run();

  if (
    Number(emailAttempts?.attempt_count ?? 0) >=
      CREW_RECOVERY_MAX_EMAIL_ATTEMPTS ||
    ipAttemptCount >= CREW_RECOVERY_MAX_IP_ATTEMPTS
  ) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType: 'account_recovery_rate_limited',
        ipHash
      }
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to verify that recovery code.'
      },
      {
        status: 429,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const codeHash =
    await hashCrewRecoveryCode(recoveryCode);

  const recoveryRecord =
    await env.OBA_DB
      .prepare(`
        SELECT
          rc.recovery_code_id,
          rc.crew_user_id,
          u.password_hash,
          u.status
        FROM crew_recovery_codes rc
        INNER JOIN crew_users u
          ON u.crew_user_id = rc.crew_user_id
        WHERE u.email = ?
          AND rc.code_hash = ?
          AND rc.used_at IS NULL
          AND rc.revoked_at IS NULL
          AND u.status = 'active'
        LIMIT 1
      `)
      .bind(email, codeHash)
      .first();

  if (!recoveryRecord) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType: 'account_recovery_failed',
        ipHash
      }
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to verify that recovery code.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const samePassword =
    await verifyCrewPassword(
      newPassword,
      recoveryRecord.password_hash
    );

  if (samePassword) {
    return Response.json(
      {
        ok: false,
        error: 'Choose a password different from your current password.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const passwordHash =
    await hashCrewPassword(newPassword);

  try {
    const recoveryBatchResults =
      await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          UPDATE crew_users
          SET
            password_hash = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND EXISTS (
              SELECT 1
              FROM crew_recovery_codes
              WHERE recovery_code_id = ?
                AND crew_user_id = ?
                AND used_at IS NULL
                AND revoked_at IS NULL
            )
        `)
        .bind(
          passwordHash,
          recoveryRecord.crew_user_id,
          recoveryRecord.recovery_code_id,
          recoveryRecord.crew_user_id
        ),

      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_codes
          SET used_at = CURRENT_TIMESTAMP
          WHERE recovery_code_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(recoveryRecord.recovery_code_id),

      env.OBA_DB
        .prepare(`
          UPDATE crew_sessions
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND revoked_at IS NULL
        `)
        .bind(recoveryRecord.crew_user_id),

      env.OBA_DB
        .prepare(`
          UPDATE crew_password_resets
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(recoveryRecord.crew_user_id),

      env.OBA_DB
        .prepare(`
          UPDATE crew_recovery_code_attempts
          SET successful = 1
          WHERE attempt_id = ?
        `)
        .bind(attemptId)
    ]);

    const passwordUpdateChanges =
      Number(
        recoveryBatchResults?.[0]?.meta?.changes ??
        recoveryBatchResults?.[0]?.meta?.rows_written ??
        0
      );

    if (passwordUpdateChanges < 1) {
      return Response.json(
        {
          ok: false,
          error: 'Unable to verify that recovery code.'
        },
        {
          status: 400,
          headers: {
            ...corsHeaders,
            'Cache-Control': 'no-store'
          }
        }
      );
    }
  } catch (error) {
    console.error('Crew account recovery failed.', {
      crewUserId: Number(recoveryRecord.crew_user_id),
      message:
        error instanceof Error
          ? error.message
          : 'Unknown account recovery error'
    });

    return Response.json(
      { ok: false, error: 'Unable to recover this account.' },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  await recordCrewSecurityEvent(
    env,
    {
      eventType: 'account_recovered_with_code',
      crewUserId: Number(recoveryRecord.crew_user_id),
      ipHash,
      details: {
        recoveryCodeId: recoveryRecord.recovery_code_id
      }
    }
  );

  return Response.json(
    {
      ok: true,
      recovered: true,
      authenticated: false
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',
        'Set-Cookie': createExpiredCrewSessionCookie()
      }
    }
  );
}


/* =========================================
   CREW ACCESS — RBAC + INVITATIONS
========================================= */

if (url.pathname === '/crew/access') {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if (request.method !== 'GET') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession = await getCrewSession(request, env);
  if (!crewSession) return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied = await requireCrewAccessPermission(env, crewSession, 'crew_access.view', corsHeaders);
  if (denied) return denied;
  const [roleRows, overrideRows] = await Promise.all([
    env.OBA_DB.prepare(`SELECT role, permission_key, allowed, updated_at FROM crew_role_permissions ORDER BY role, permission_key`).all(),
    env.OBA_DB.prepare(`SELECT crew_user_id, permission_key, override_value, reason, updated_at FROM crew_permission_overrides ORDER BY crew_user_id, permission_key`).all()
  ]);
  const effectivePermissions = await getCrewEffectivePermissions(env, crewSession);
  return Response.json({ok:true,permissionKeys:CREW_PERMISSION_KEYS,rolePermissions:roleRows.results||[],overrides:overrideRows.results||[],actor:{crewUserId:Number(crewSession.crewUserId),role:crewSession.role,effectivePermissions}}, {status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/role-permission') {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if (request.method !== 'POST') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);
  if(!crewSession) return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(String(crewSession.role).toLowerCase()!=='owner') return Response.json({ok:false,error:'Owner access is required to change role templates.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let body; try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const role=String(body?.role||'').toLowerCase(), key=String(body?.permissionKey||'').trim(), allowed=body?.allowed===true||body?.allowed===1;
  if(!['crew','manager'].includes(role)||!CREW_PERMISSION_KEY_SET.has(key)) return Response.json({ok:false,error:'Invalid role or permission.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  await env.OBA_DB.prepare(`INSERT INTO crew_role_permissions(role,permission_key,allowed,updated_by_crew_user_id) VALUES(?,?,?,?) ON CONFLICT(role,permission_key) DO UPDATE SET allowed=excluded.allowed,updated_by_crew_user_id=excluded.updated_by_crew_user_id,updated_at=CURRENT_TIMESTAMP`).bind(role,key,allowed?1:0,Number(crewSession.crewUserId)).run();
  await recordCrewSecurityEvent(env,{eventType:'crew_role_permission_changed',crewUserId:Number(crewSession.crewUserId),details:{role,permissionKey:key,allowed}});
  return Response.json({ok:true,role,permissionKey:key,allowed},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/member-permissions') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='GET')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew_access.view',corsHeaders);if(denied)return denied;
  const targetId=Number(url.searchParams.get('crewUserId'));if(!Number.isInteger(targetId)||targetId<1)return Response.json({ok:false,error:'A valid Crew member is required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId);if(!target)return Response.json({ok:false,error:'Crew member not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const effectivePermissions=await getCrewEffectivePermissions(env,{crewUserId:targetId,role:target.role});
  const overrides=await env.OBA_DB.prepare(`SELECT permission_key,override_value,reason,updated_at FROM crew_permission_overrides WHERE crew_user_id=? ORDER BY permission_key`).bind(targetId).all();
  return Response.json({ok:true,user:{crewUserId:targetId,email:target.email,firstName:target.first_name,lastName:target.last_name,role:target.role,status:target.status},effectivePermissions,overrides:overrides.results||[]},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/member-permission') {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if (request.method !== 'POST') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);
  if(!crewSession) return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.permissions',corsHeaders); if(denied)return denied;
  let body; try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const targetId=Number(body?.crewUserId), key=String(body?.permissionKey||'').trim(), value=String(body?.overrideValue||'inherit').toLowerCase();
  if(!Number.isInteger(targetId)||targetId<1||!CREW_PERMISSION_KEY_SET.has(key)||!['inherit','allow','deny'].includes(value)) return Response.json({ok:false,error:'Invalid permission override.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId); if(!canAdministerCrewTarget(crewSession,target)) return Response.json({ok:false,error:'You cannot change permissions for that account.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(String(crewSession.role).toLowerCase()!=='owner' && value!=='inherit' && !(await canCrewGrantPermission(env,crewSession,key,null,value))) return Response.json({ok:false,error:'You do not have authority to grant that permission.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(value==='inherit') await env.OBA_DB.prepare(`DELETE FROM crew_permission_overrides WHERE crew_user_id=? AND permission_key=?`).bind(targetId,key).run();
  else await env.OBA_DB.prepare(`INSERT INTO crew_permission_overrides(crew_user_id,permission_key,override_value,updated_by_crew_user_id,reason) VALUES(?,?,?,?,?) ON CONFLICT(crew_user_id,permission_key) DO UPDATE SET override_value=excluded.override_value,updated_by_crew_user_id=excluded.updated_by_crew_user_id,reason=excluded.reason,updated_at=CURRENT_TIMESTAMP`).bind(targetId,key,value,Number(crewSession.crewUserId),cleanContactText(body?.reason,500)||null).run();
  await recordCrewSecurityEvent(env,{eventType:'crew_member_permission_changed',crewUserId:targetId,details:{initiatedByCrewUserId:Number(crewSession.crewUserId),permissionKey:key,overrideValue:value}});
  return Response.json({ok:true,crewUserId:targetId,permissionKey:key,overrideValue:value},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}
if (url.pathname === '/crew/scoped-access') {
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  const crewSession=await getCrewSession(request,env);
  if(!crewSession) return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(request.method==='GET'){
    const denied=await requireCrewAccessPermission(env,crewSession,'crew_access.view',corsHeaders); if(denied)return denied;
    const targetId=Number(url.searchParams.get('crewUserId'));
    if(!Number.isInteger(targetId)||targetId<1) return Response.json({ok:false,error:'A valid Crew member is required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
    const rows=await env.OBA_DB.prepare(`SELECT assignment_id,crew_user_id,permission_key,manager_key,record_type,record_id,section_key,action_key,effect,reason,granted_by_crew_user_id,starts_at,expires_at,revoked_at,created_at,updated_at FROM crew_access_assignments WHERE crew_user_id=? ORDER BY created_at DESC`).bind(targetId).all();
    return Response.json({ok:true,assignments:rows.results||[]},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  }
  if(request.method!=='POST') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.permissions',corsHeaders); if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const targetId=Number(body?.crewUserId),permissionKey=String(body?.permissionKey||'').trim(),effect=String(body?.effect||'').toLowerCase(),reason=cleanContactText(body?.reason,500),scope=normalizeCrewAccessScope(body);
  if(!Number.isInteger(targetId)||targetId<1||!CREW_PERMISSION_KEY_SET.has(permissionKey)||!['allow','deny'].includes(effect)||!reason||!validCrewAccessScope(scope)) return Response.json({ok:false,error:'Invalid scoped access assignment.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId); if(!canAdministerCrewTarget(crewSession,target)) return Response.json({ok:false,error:'You cannot change access for that account.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(!(await canCrewGrantPermission(env,crewSession,permissionKey,scope.managerKey,effect))) return Response.json({ok:false,error:'You do not have authority to grant that scoped access.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let expiresAt=null;if(body?.expiresAt){const d=new Date(body.expiresAt);if(Number.isNaN(d.getTime())||d.getTime()<=Date.now())return Response.json({ok:false,error:'Expiration must be in the future.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});expiresAt=d.toISOString();}
  const assignmentId=crypto.randomUUID();
  await env.OBA_DB.prepare(`INSERT INTO crew_access_assignments(assignment_id,crew_user_id,permission_key,manager_key,record_type,record_id,section_key,action_key,effect,reason,granted_by_crew_user_id,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(assignmentId,targetId,permissionKey,scope.managerKey,scope.recordType,scope.recordId,scope.sectionKey,scope.actionKey,effect,reason,Number(crewSession.crewUserId),expiresAt).run();
  await recordCanonicalAuditEvent(env,{objectType:'crew_access_assignment',objectId:assignmentId,actorId:Number(crewSession.crewUserId),action:'created',reason,newState:{crewUserId:targetId,permissionKey,effect,...scope,expiresAt}});
  return Response.json({ok:true,assignmentId},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/scoped-access/revoke') {
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.permissions',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const assignmentId=String(body?.assignmentId||'').trim(),reason=cleanContactText(body?.reason,500);if(!assignmentId||!reason)return Response.json({ok:false,error:'Assignment and reason are required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const row=await env.OBA_DB.prepare(`SELECT * FROM crew_access_assignments WHERE assignment_id=? AND revoked_at IS NULL LIMIT 1`).bind(assignmentId).first();if(!row)return Response.json({ok:false,error:'Active assignment not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,Number(row.crew_user_id));if(!canAdministerCrewTarget(crewSession,target)||!(await canCrewGrantPermission(env,crewSession,row.permission_key,row.manager_key,'deny')))return Response.json({ok:false,error:'You do not have authority to revoke that assignment.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  await env.OBA_DB.prepare(`UPDATE crew_access_assignments SET revoked_at=CURRENT_TIMESTAMP,revoked_by_crew_user_id=?,revoke_reason=?,updated_at=CURRENT_TIMESTAMP WHERE assignment_id=? AND revoked_at IS NULL`).bind(Number(crewSession.crewUserId),reason,assignmentId).run();
  await recordCanonicalAuditEvent(env,{objectType:'crew_access_assignment',objectId:assignmentId,actorId:Number(crewSession.crewUserId),action:'revoked',reason,previousState:row});
  return Response.json({ok:true,assignmentId},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/access-request') {
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const permissionKey=String(body?.permissionKey||'').trim(),reason=cleanContactText(body?.reason,500),scope=normalizeCrewAccessScope(body);
  if(!CREW_PERMISSION_KEY_SET.has(permissionKey)||!reason||!validCrewAccessScope(scope))return Response.json({ok:false,error:'Invalid access request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let requestedUntil=null;if(body?.requestedUntil){const d=new Date(body.requestedUntil);if(Number.isNaN(d.getTime())||d.getTime()<=Date.now())return Response.json({ok:false,error:'Requested expiration must be in the future.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});requestedUntil=d.toISOString();}
  const requestId=crypto.randomUUID();
  await env.OBA_DB.prepare(`INSERT INTO crew_access_requests(request_id,crew_user_id,permission_key,manager_key,record_type,record_id,section_key,action_key,requested_effect,reason,requested_until) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(requestId,Number(crewSession.crewUserId),permissionKey,scope.managerKey,scope.recordType,scope.recordId,scope.sectionKey,scope.actionKey,'allow',reason,requestedUntil).run();
  await recordCanonicalAuditEvent(env,{objectType:'crew_access_request',objectId:requestId,actorId:Number(crewSession.crewUserId),action:'requested',reason,newState:{permissionKey,...scope,requestedUntil}});
  return Response.json({ok:true,requestId,status:'pending'},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/access-requests') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='GET')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew_access.view',corsHeaders);if(denied)return denied;
  const rows=await env.OBA_DB.prepare(`SELECT * FROM crew_access_requests ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 250`).all();
  return Response.json({ok:true,requests:rows.results||[]},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/access-request/resolve') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.permissions',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const requestId=String(body?.requestId||'').trim(),decision=String(body?.decision||'').toLowerCase(),resolutionReason=cleanContactText(body?.reason,500);if(!requestId||!['approved','denied'].includes(decision)||!resolutionReason)return Response.json({ok:false,error:'Request, decision, and reason are required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const row=await env.OBA_DB.prepare(`SELECT * FROM crew_access_requests WHERE request_id=? AND status='pending' LIMIT 1`).bind(requestId).first();if(!row)return Response.json({ok:false,error:'Pending access request not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,Number(row.crew_user_id));if(!canAdministerCrewTarget(crewSession,target))return Response.json({ok:false,error:'You cannot administer that Crew account.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(decision==='approved'&&!(await canCrewGrantPermission(env,crewSession,row.permission_key,row.manager_key,'allow')))return Response.json({ok:false,error:'You do not have authority to approve that access.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let assignmentId=null;if(decision==='approved'){assignmentId=crypto.randomUUID();await env.OBA_DB.prepare(`INSERT INTO crew_access_assignments(assignment_id,crew_user_id,permission_key,manager_key,record_type,record_id,section_key,action_key,effect,reason,granted_by_crew_user_id,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(assignmentId,Number(row.crew_user_id),row.permission_key,row.manager_key,row.record_type,row.record_id,row.section_key,row.action_key,'allow',`Approved access request ${requestId}: ${resolutionReason}`,Number(crewSession.crewUserId),row.requested_until).run();}
  await env.OBA_DB.prepare(`UPDATE crew_access_requests SET status=?,resolved_by_crew_user_id=?,resolution_reason=?,resolved_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE request_id=? AND status='pending'`).bind(decision,Number(crewSession.crewUserId),resolutionReason,requestId).run();
  await recordCanonicalAuditEvent(env,{objectType:'crew_access_request',objectId:requestId,actorId:Number(crewSession.crewUserId),action:decision,reason:resolutionReason,previousState:row,newState:{status:decision,assignmentId}});
  return Response.json({ok:true,requestId,status:decision,assignmentId},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/grant-authority') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(String(crewSession.role).toLowerCase()!=='owner')return Response.json({ok:false,error:'Owner access is required to configure granting authority.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const targetId=Number(body?.crewUserId),permissionKey=String(body?.permissionKey||'').trim(),managerKey=crewAccessContextValue(body?.managerKey),reason=cleanContactText(body?.reason,500);if(!Number.isInteger(targetId)||targetId<1||!CREW_PERMISSION_KEY_SET.has(permissionKey)||!reason)return Response.json({ok:false,error:'Invalid grant authority.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId);if(!target||!['crew','manager'].includes(String(target.role).toLowerCase()))return Response.json({ok:false,error:'Eligible Crew account not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let expiresAt=null;if(body?.expiresAt){const d=new Date(body.expiresAt);if(Number.isNaN(d.getTime())||d.getTime()<=Date.now())return Response.json({ok:false,error:'Expiration must be in the future.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});expiresAt=d.toISOString();}
  const authorityId=crypto.randomUUID();await env.OBA_DB.prepare(`INSERT INTO crew_grant_authorities(authority_id,crew_user_id,permission_key,manager_key,may_grant_allow,may_grant_deny,reason,granted_by_crew_user_id,expires_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(authorityId,targetId,permissionKey,managerKey,body?.mayGrantAllow===false?0:1,body?.mayGrantDeny===false?0:1,reason,Number(crewSession.crewUserId),expiresAt).run();
  await recordCanonicalAuditEvent(env,{objectType:'crew_grant_authority',objectId:authorityId,actorId:Number(crewSession.crewUserId),action:'created',reason,newState:{crewUserId:targetId,permissionKey,managerKey,expiresAt}});
  return Response.json({ok:true,authorityId},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/access-audit') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='GET')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew_access.view',corsHeaders);if(denied)return denied;
  const rows=await env.OBA_DB.prepare(`SELECT * FROM canonical_audit_events WHERE object_type IN ('crew_access_assignment','crew_access_request','crew_grant_authority') ORDER BY created_at DESC LIMIT 250`).all();
  return Response.json({ok:true,events:rows.results||[]},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}
    if (url.pathname === '/crew/member-role') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env); if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.roles',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const targetId=Number(body?.crewUserId),newRole=String(body?.role||'').toLowerCase();
  if(!Number.isInteger(targetId)||!['crew','manager'].includes(newRole))return Response.json({ok:false,error:'Invalid account or role.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId);if(!canAdministerCrewTarget(crewSession,target))return Response.json({ok:false,error:'You cannot change that account role.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(String(crewSession.role).toLowerCase()!=='owner'&&newRole!=='crew')return Response.json({ok:false,error:'Only the Owner can promote a Crew member to Manager.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  await env.OBA_DB.prepare(`UPDATE crew_users SET role=?,updated_at=CURRENT_TIMESTAMP WHERE crew_user_id=? AND role!='owner'`).bind(newRole,targetId).run();
  await recordCrewSecurityEvent(env,{eventType:'crew_member_role_changed',crewUserId:targetId,details:{initiatedByCrewUserId:Number(crewSession.crewUserId),previousRole:target.role,newRole}});
  return Response.json({ok:true,crewUserId:targetId,role:newRole},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/member-status') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.disable',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const targetId=Number(body?.crewUserId),status=String(body?.status||'').toLowerCase();if(!Number.isInteger(targetId)||!['active','disabled'].includes(status))return Response.json({ok:false,error:'Invalid account status.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const target=await loadCrewTarget(env,targetId);if(!canAdministerCrewTarget(crewSession,target))return Response.json({ok:false,error:'You cannot change that account status.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  await env.OBA_DB.batch([env.OBA_DB.prepare(`UPDATE crew_users SET status=?,updated_at=CURRENT_TIMESTAMP WHERE crew_user_id=? AND role!='owner'`).bind(status,targetId),env.OBA_DB.prepare(`UPDATE crew_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE crew_user_id=? AND revoked_at IS NULL`).bind(targetId)]);
  await recordCrewSecurityEvent(env,{eventType:'crew_member_status_changed',crewUserId:targetId,details:{initiatedByCrewUserId:Number(crewSession.crewUserId),status}});
  return Response.json({ok:true,crewUserId:targetId,status},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

async function sendCrewInvitationEmail(env, invitation, rawToken) {
  const inviteUrl='https://ollysbakedassortments.com/crew/accept-invite.html?token='+encodeURIComponent(rawToken);
  await sendOBAEmail(env,{to:invitation.email,subject:'You’re invited to OBA Cookie Crew',text:[`Hi ${invitation.firstName},`,'','You’ve been invited to join OBA Cookie Crew.',`Role: ${invitation.role === 'manager' ? 'Manager' : 'Crew'}`,'','Create your Crew password:',inviteUrl,'',`This invitation expires in ${CREW_INVITATION_TTL_DAYS} days and can only be used once.`].join('\n'),html:`<!doctype html><html><body style="margin:0;padding:0;background:#f7f1e7;font-family:Arial,Helvetica,sans-serif;color:#3a2a20"><div style="max-width:600px;margin:0 auto;padding:32px 20px"><div style="background:#fff;border:1px solid #eadfce;border-radius:18px;padding:32px"><p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8b674d">OBA Cookie Crew</p><h1 style="margin:0 0 18px;font-size:28px">You’re invited</h1><p style="font-size:16px;line-height:1.6">Hi ${escapeContactHtml(invitation.firstName)}, you’ve been invited to join OBA Cookie Crew as <strong>${invitation.role==='manager'?'Manager':'Crew'}</strong>.</p><p style="margin:24px 0"><a href="${inviteUrl}" style="display:inline-block;background:#5b3a29;color:#fff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:999px">Create Crew Account</a></p><p style="font-size:14px;color:#6d594c">This invitation expires in ${CREW_INVITATION_TTL_DAYS} days and can only be used once.</p></div></div></body></html>`});
}

if (url.pathname === '/crew/invitations' || url.pathname === '/crew/invite') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const denied=await requireCrewAccessPermission(env,crewSession,'crew.invite',corsHeaders);if(denied)return denied;
  if(request.method==='GET'){
    await env.OBA_DB.prepare(`UPDATE crew_invitations SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE status='pending' AND datetime(expires_at)<=datetime('now')`).run();
    const rows=await env.OBA_DB.prepare(`SELECT invitation_id,email,first_name,last_name,role,status,expires_at,accepted_at,revoked_at,created_at,updated_at,invited_by_crew_user_id FROM crew_invitations ORDER BY created_at DESC LIMIT 100`).all();
    return Response.json({ok:true,invitations:rows.results||[]},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  }
  if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const email=cleanContactText(body?.email,254).toLowerCase(),firstName=cleanContactText(body?.firstName,80),lastName=cleanContactText(body?.lastName,80),role=String(body?.role||'crew').toLowerCase();
  if(!validateContactEmail(email)||!firstName||!lastName||!['crew','manager'].includes(role))return Response.json({ok:false,error:'Valid name, email, and role are required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  if(role==='manager' && !(await hasCrewPermission(env,crewSession,'crew.invite_manager')))return Response.json({ok:false,error:'You do not have permission to invite Managers.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const existing=await env.OBA_DB.prepare(`SELECT crew_user_id FROM crew_users WHERE lower(email)=lower(?) LIMIT 1`).bind(email).first();if(existing)return Response.json({ok:false,error:'A Crew account already exists for that email.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  await env.OBA_DB.prepare(`UPDATE crew_invitations SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE status='pending' AND datetime(expires_at)<=datetime('now')`).run();
  const pending=await env.OBA_DB.prepare(`SELECT invitation_id FROM crew_invitations WHERE lower(email)=lower(?) AND status='pending' LIMIT 1`).bind(email).first();if(pending)return Response.json({ok:false,error:'A pending invitation already exists for that email.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const rawToken=createCrewPasswordResetToken(),tokenHash=await hashCrewPasswordResetToken(rawToken),invitationId=crypto.randomUUID(),expiresAt=new Date(Date.now()+CREW_INVITATION_TTL_DAYS*86400000).toISOString();
  await env.OBA_DB.prepare(`INSERT INTO crew_invitations(invitation_id,email,first_name,last_name,role,token_hash,invited_by_crew_user_id,status,expires_at) VALUES(?,?,?,?,?,?,?,'pending',?)`).bind(invitationId,email,firstName,lastName,role,tokenHash,Number(crewSession.crewUserId),expiresAt).run();
  try{await sendCrewInvitationEmail(env,{email,firstName,lastName,role},rawToken);}catch(error){await env.OBA_DB.prepare(`UPDATE crew_invitations SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE invitation_id=?`).bind(invitationId).run();console.error('Crew invitation email failed:',error);return Response.json({ok:false,error:'The Crew invitation could not be delivered.'},{status:502,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  await recordCrewSecurityEvent(env,{eventType:'crew_invitation_sent',crewUserId:Number(crewSession.crewUserId),details:{invitationId,email,role,expiresAt}});
  return Response.json({ok:true,invitationId,email,role,expiresAt},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/invitation/resend') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});const denied=await requireCrewAccessPermission(env,crewSession,'crew.invite',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}const invitationId=String(body?.invitationId||'').trim();const invitation=await env.OBA_DB.prepare(`SELECT invitation_id,email,first_name,last_name,role,status FROM crew_invitations WHERE invitation_id=? LIMIT 1`).bind(invitationId).first();if(!invitation||invitation.status!=='pending')return Response.json({ok:false,error:'Pending invitation not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});if(invitation.role==='manager'&&!(await hasCrewPermission(env,crewSession,'crew.invite_manager')))return Response.json({ok:false,error:'You cannot manage Manager invitations.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const rawToken=createCrewPasswordResetToken(),tokenHash=await hashCrewPasswordResetToken(rawToken),expiresAt=new Date(Date.now()+CREW_INVITATION_TTL_DAYS*86400000).toISOString();await env.OBA_DB.prepare(`UPDATE crew_invitations SET token_hash=?,expires_at=?,updated_at=CURRENT_TIMESTAMP WHERE invitation_id=? AND status='pending'`).bind(tokenHash,expiresAt,invitationId).run();try{await sendCrewInvitationEmail(env,{email:invitation.email,firstName:invitation.first_name,lastName:invitation.last_name,role:invitation.role},rawToken);}catch(error){console.error('Crew invitation resend failed:',error);return Response.json({ok:false,error:'The Crew invitation could not be delivered.'},{status:502,headers:{...corsHeaders,'Cache-Control':'no-store'}})}await recordCrewSecurityEvent(env,{eventType:'crew_invitation_resent',crewUserId:Number(crewSession.crewUserId),details:{invitationId,email:invitation.email,role:invitation.role,expiresAt}});return Response.json({ok:true,invitationId,expiresAt},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/invitation/revoke') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const crewSession=await getCrewSession(request,env);if(!crewSession)return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});const denied=await requireCrewAccessPermission(env,crewSession,'crew.invite',corsHeaders);if(denied)return denied;
  let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}const invitationId=String(body?.invitationId||'').trim();const invitation=await env.OBA_DB.prepare(`SELECT invitation_id,role,status FROM crew_invitations WHERE invitation_id=? LIMIT 1`).bind(invitationId).first();if(!invitation||invitation.status!=='pending')return Response.json({ok:false,error:'Pending invitation not found.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});if(invitation.role==='manager'&&String(crewSession.role).toLowerCase()!=='owner'&&!(await hasCrewPermission(env,crewSession,'crew.invite_manager')))return Response.json({ok:false,error:'You cannot manage Manager invitations.'},{status:403,headers:{...corsHeaders,'Cache-Control':'no-store'}});await env.OBA_DB.prepare(`UPDATE crew_invitations SET status='revoked',revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE invitation_id=? AND status='pending'`).bind(invitationId).run();return Response.json({ok:true,invitationId,status:'revoked'},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/invitation') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});if(request.method!=='GET')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});const token=String(url.searchParams.get('token')||'').trim();if(!token)return Response.json({ok:false,error:'Invitation token is required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});const tokenHash=await hashCrewPasswordResetToken(token);const invitation=await env.OBA_DB.prepare(`SELECT invitation_id,email,first_name,last_name,role,expires_at FROM crew_invitations WHERE token_hash=? AND status='pending' AND datetime(expires_at)>datetime('now') LIMIT 1`).bind(tokenHash).first();if(!invitation)return Response.json({ok:false,error:'This invitation is invalid or has expired.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});return Response.json({ok:true,invitation:{invitationId:invitation.invitation_id,email:invitation.email,firstName:invitation.first_name,lastName:invitation.last_name,role:invitation.role,expiresAt:invitation.expires_at}},{status:200,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

if (url.pathname === '/crew/invitation/accept') {
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:corsHeaders});if(request.method!=='POST')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'no-store'}});let body;try{body=await request.json();}catch{return Response.json({ok:false,error:'Invalid request.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}const token=String(body?.token||'').trim(),password=typeof body?.password==='string'?body.password:'';if(!token||password.length<12)return Response.json({ok:false,error:'A valid invitation and password of at least 12 characters are required.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});const tokenHash=await hashCrewPasswordResetToken(token);const invitation=await env.OBA_DB.prepare(`SELECT invitation_id,email,first_name,last_name,role,expires_at FROM crew_invitations WHERE token_hash=? AND status='pending' AND datetime(expires_at)>datetime('now') LIMIT 1`).bind(tokenHash).first();if(!invitation)return Response.json({ok:false,error:'This invitation is invalid or has expired.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}});const existing=await env.OBA_DB.prepare(`SELECT crew_user_id FROM crew_users WHERE lower(email)=lower(?) LIMIT 1`).bind(invitation.email).first();if(existing)return Response.json({ok:false,error:'A Crew account already exists for this email.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});let passwordHash;try{passwordHash=await hashCrewPassword(password);}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:'Unable to create account.'},{status:400,headers:{...corsHeaders,'Cache-Control':'no-store'}})}
  const userInsert=await env.OBA_DB.prepare(`INSERT INTO crew_users(email,password_hash,first_name,last_name,role,status) SELECT ?,?,?,?,?, 'active' WHERE EXISTS(SELECT 1 FROM crew_invitations WHERE invitation_id=? AND status='pending' AND datetime(expires_at)>datetime('now'))`).bind(invitation.email,passwordHash,invitation.first_name,invitation.last_name,invitation.role,invitation.invitation_id).run();if(Number(userInsert.meta?.changes||0)!==1)return Response.json({ok:false,error:'This invitation could not be accepted.'},{status:409,headers:{...corsHeaders,'Cache-Control':'no-store'}});const newUser=await env.OBA_DB.prepare(`SELECT crew_user_id FROM crew_users WHERE lower(email)=lower(?) LIMIT 1`).bind(invitation.email).first();await env.OBA_DB.prepare(`UPDATE crew_invitations SET status='accepted',accepted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE invitation_id=? AND status='pending'`).bind(invitation.invitation_id).run();await recordCrewSecurityEvent(env,{eventType:'crew_invitation_accepted',crewUserId:Number(newUser?.crew_user_id)||null,details:{invitationId:invitation.invitation_id,role:invitation.role}});return Response.json({ok:true,accepted:true},{status:201,headers:{...corsHeaders,'Cache-Control':'no-store'}});
}

/* =========================================
   CREW DIRECTORY + ADMINISTRATIVE RECOVERY
========================================= */

if (url.pathname === '/crew/users') {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'GET') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      { status: 405, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const crewSession = await getCrewSession(request, env);
  if (!crewSession) {
    return Response.json(
      { ok: false, error: 'Authentication required.' },
      { status: 401, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const crewAccessDenied = await requireCrewAccessPermission(
    env, crewSession, 'crew_access.view', corsHeaders
  );
  if (crewAccessDenied) return crewAccessDenied;

  const result = await env.OBA_DB.prepare(`
    SELECT crew_user_id, email, first_name, last_name, role, status,
           created_at, updated_at, last_login_at
    FROM crew_users
    ORDER BY
      CASE lower(role) WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 ELSE 3 END,
      lower(last_name), lower(first_name), lower(email)
  `).all();

  const actorRole = String(crewSession.role).toLowerCase();
  const actorId = Number(crewSession.crewUserId);
  const actorCanRecover = await hasCrewPermission(env, crewSession, 'crew.recover');

  const users = (result.results || []).map(row => {
    const targetRole = String(row.role || '').toLowerCase();
    const targetId = Number(row.crew_user_id);
    const canRecover =
      actorCanRecover &&
      targetId !== actorId &&
      row.status === 'active' &&
      (
        actorRole === 'owner'
          ? targetRole !== 'owner'
          : targetRole === 'crew'
      );

    return {
      crewUserId: targetId,
      email: row.email,
      firstName: row.first_name,
      lastName: row.last_name,
      role: row.role,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastLoginAt: row.last_login_at,
      canRecover
    };
  });

  return Response.json(
    { ok: true, users },
    { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
  );
}

if (url.pathname === '/crew/admin-recovery') {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Method Not Allowed' },
      { status: 405, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const crewSession = await getCrewSession(request, env);
  if (!crewSession) {
    return Response.json(
      { ok: false, error: 'Authentication required.' },
      { status: 401, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const actorRole = String(crewSession.role || '').toLowerCase();
  const recoveryDenied = await requireCrewAccessPermission(
    env, crewSession, 'crew.recover', corsHeaders
  );
  if (recoveryDenied) return recoveryDenied;

  let body;
  try { body = await request.json(); }
  catch {
    return Response.json(
      { ok: false, error: 'Invalid request.' },
      { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const targetCrewUserId = Number(body?.crewUserId);
  if (!Number.isInteger(targetCrewUserId) || targetCrewUserId <= 0) {
    return Response.json(
      { ok: false, error: 'A valid Crew member is required.' },
      { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  if (targetCrewUserId === Number(crewSession.crewUserId)) {
    return Response.json(
      { ok: false, error: 'Use Account Settings to recover your own account.' },
      { status: 400, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const target = await env.OBA_DB.prepare(`
    SELECT crew_user_id, email, first_name, last_name, role, status
    FROM crew_users
    WHERE crew_user_id = ?
    LIMIT 1
  `).bind(targetCrewUserId).first();

  if (!target || target.status !== 'active') {
    return Response.json(
      { ok: false, error: 'That Crew account is not available for recovery.' },
      { status: 404, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const targetRole = String(target.role || '').toLowerCase();
  const allowed = actorRole === 'owner'
    ? targetRole !== 'owner'
    : targetRole === 'crew';

  if (!allowed) {
    return Response.json(
      { ok: false, error: 'You do not have permission to recover that Crew account.' },
      { status: 403, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const resetToken = createCrewPasswordResetToken();
  const tokenHash = await hashCrewPasswordResetToken(resetToken);
  const resetId = crypto.randomUUID();
  const expiresAt = getCrewPasswordResetExpiry();
  const actorIpHash = await hashCrewLoginIp(request);

  try {
    await env.OBA_DB.batch([
      env.OBA_DB.prepare(`
        UPDATE crew_password_resets
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE crew_user_id = ?
          AND used_at IS NULL
          AND revoked_at IS NULL
      `).bind(targetCrewUserId),
      env.OBA_DB.prepare(`
        INSERT INTO crew_password_resets (
          reset_id, crew_user_id, token_hash, expires_at, requested_ip_hash
        ) VALUES (?, ?, ?, ?, ?)
      `).bind(resetId, targetCrewUserId, tokenHash, expiresAt, actorIpHash)
    ]);
  } catch (error) {
    console.error('Administrative Crew recovery creation failed:', error);
    return Response.json(
      { ok: false, error: 'Unable to create the recovery invitation.' },
      { status: 500, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  const resetUrl =
    'https://ollysbakedassortments.com/crew/reset-password.html?token=' +
    encodeURIComponent(resetToken);

  try {
    await sendOBAEmail(env, {
      to: target.email,
      subject: 'OBA Cookie Crew account recovery',
      text: [
        'OBA Cookie Crew account recovery', '',
        'An authorized OBA Crew administrator sent you a secure account recovery link.', '',
        'Use this link to choose a new password:', resetUrl, '',
        `This link expires in ${CREW_PASSWORD_RESET_TTL_MINUTES} minutes and can only be used once.`, '',
        'OBA staff cannot see or choose your password.',
        'If you were not expecting this message, contact the OBA owner.'
      ].join('\n'),
      html: `<!doctype html><html><body style="margin:0;padding:0;background:#f7f1e7;font-family:Arial,Helvetica,sans-serif;color:#3a2a20;"><div style="max-width:600px;margin:0 auto;padding:32px 20px;"><div style="background:#fff;border:1px solid #eadfce;border-radius:18px;padding:32px;"><p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8b674d;">OBA Cookie Crew</p><h1 style="margin:0 0 18px;font-size:28px;line-height:1.2;color:#3a2a20;">Recover your Crew account</h1><p style="margin:0 0 22px;font-size:16px;line-height:1.6;">An authorized OBA Crew administrator sent you a secure account recovery link.</p><p style="margin:0 0 24px;"><a href="${resetUrl}" style="display:inline-block;background:#5b3a29;color:#fff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:999px;">Choose a New Password</a></p><p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#6d594c;">This link expires in ${CREW_PASSWORD_RESET_TTL_MINUTES} minutes and can only be used once.</p><p style="margin:0;font-size:14px;line-height:1.6;color:#6d594c;">OBA staff cannot see or choose your password. If you were not expecting this message, contact the OBA owner.</p></div></div></body></html>`
    });
  } catch (error) {
    console.error('Administrative Crew recovery email failed:', error);
    await env.OBA_DB.prepare(`
      UPDATE crew_password_resets
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE reset_id = ? AND used_at IS NULL AND revoked_at IS NULL
    `).bind(resetId).run();

    await recordCrewSecurityEvent(env, {
      eventType: 'admin_recovery_email_delivery_failed',
      crewUserId: targetCrewUserId,
      resetId,
      ipHash: actorIpHash,
      details: { initiatedByCrewUserId: Number(crewSession.crewUserId) }
    });

    return Response.json(
      { ok: false, error: 'The recovery invitation could not be delivered.' },
      { status: 502, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  await recordCrewSecurityEvent(env, {
    eventType: 'admin_recovery_invitation_sent',
    crewUserId: targetCrewUserId,
    resetId,
    ipHash: actorIpHash,
    details: {
      initiatedByCrewUserId: Number(crewSession.crewUserId),
      initiatedByRole: actorRole,
      targetRole,
      expiresAt
    }
  });

  return Response.json(
    {
      ok: true,
      message: 'Recovery invitation sent.',
      expiresAt
    },
    { status: 200, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } }
  );
}


/* =========================================
   CREW FORGOT PASSWORD
========================================= */

if (url.pathname === '/crew/forgot-password') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      {
        ok: false,
        error: 'Invalid request.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  const email =
    typeof body?.email === 'string'
      ? body.email.trim().toLowerCase()
      : '';

  if (!email) {
    return Response.json(
      {
        ok: false,
        error: 'Email is required.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }

  /*
   * From this point forward, every validly formed
   * request receives the same public response.
   */
  const genericResponse = () =>
    Response.json(
      {
        ok: true,
        message:
          'If that email belongs to an active Cookie Crew account, password reset instructions will be sent.'
      },
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );

  const requestId =
    crypto.randomUUID();

  const emailHash =
    await hashCrewSecurityValue(email);

  const requestedIpHash =
    await hashCrewLoginIp(request);

  /*
   * Best-effort retention cleanup. This removes old
   * request/audit material without ever storing raw
   * reset tokens.
   */
  try {
    await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          DELETE FROM crew_password_reset_attempts
          WHERE attempted_at <
            datetime(
              'now',
              '-' || ? || ' days'
            )
        `)
        .bind(
          CREW_PASSWORD_RESET_ATTEMPT_RETENTION_DAYS
        ),

      env.OBA_DB
        .prepare(`
          DELETE FROM crew_password_resets
          WHERE created_at <
            datetime(
              'now',
              '-' || ? || ' days'
            )
            AND (
              used_at IS NOT NULL
              OR revoked_at IS NOT NULL
              OR datetime(expires_at) <=
                 datetime('now')
            )
        `)
        .bind(
          CREW_PASSWORD_RESET_RECORD_RETENTION_DAYS
        )
    ]);
  } catch (cleanupError) {
    console.error(
      'Crew password reset cleanup failed:',
      cleanupError
    );
  }

  const recentEmailRequests =
    await env.OBA_DB
      .prepare(`
        SELECT COUNT(*) AS request_count
        FROM crew_password_reset_attempts
        WHERE email_hash = ?
          AND attempted_at >=
            datetime(
              'now',
              '-' || ? || ' minutes'
            )
      `)
      .bind(
        emailHash,
        CREW_PASSWORD_RESET_RATE_WINDOW_MINUTES
      )
      .first();

  let recentIpRequestCount = 0;

  if (requestedIpHash) {
    const recentIpRequests =
      await env.OBA_DB
        .prepare(`
          SELECT COUNT(*) AS request_count
          FROM crew_password_reset_attempts
          WHERE ip_hash = ?
            AND attempted_at >=
              datetime(
                'now',
                '-' || ? || ' minutes'
              )
        `)
        .bind(
          requestedIpHash,
          CREW_PASSWORD_RESET_RATE_WINDOW_MINUTES
        )
        .first();

    recentIpRequestCount =
      Number(
        recentIpRequests?.request_count ?? 0
      );
  }

  const emailRequestCount =
    Number(
      recentEmailRequests?.request_count ?? 0
    );

  await env.OBA_DB
    .prepare(`
      INSERT INTO crew_password_reset_attempts (
        request_id,
        email_hash,
        ip_hash
      )
      VALUES (?, ?, ?)
    `)
    .bind(
      requestId,
      emailHash,
      requestedIpHash
    )
    .run();

  if (
    emailRequestCount >=
      CREW_PASSWORD_RESET_MAX_EMAIL_REQUESTS ||
    recentIpRequestCount >=
      CREW_PASSWORD_RESET_MAX_IP_REQUESTS
  ) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType:
          'password_reset_rate_limited',
        ipHash: requestedIpHash
      }
    );

    return genericResponse();
  }

  /*
   * A reset may be requested with either the primary
   * Crew email or a verified backup recovery email.
   * The public response remains identical either way.
   */
  const crewUser =
    await env.OBA_DB
      .prepare(`
        SELECT
          cu.crew_user_id,
          cu.email,
          cu.status,
          CASE
            WHEN lower(cu.email) = ? THEN cu.email
            WHEN lower(cre.recovery_email) = ?
              AND cre.verified_at IS NOT NULL
              THEN cre.recovery_email
            ELSE NULL
          END AS recovery_destination
        FROM crew_users cu
        LEFT JOIN crew_recovery_emails cre
          ON cre.crew_user_id = cu.crew_user_id
        WHERE lower(cu.email) = ?
           OR (
             lower(cre.recovery_email) = ?
             AND cre.verified_at IS NOT NULL
           )
        LIMIT 1
      `)
      .bind(email, email, email, email)
      .first();

  const eligibleAccount =
    Boolean(
      crewUser &&
      crewUser.status === 'active' &&
      crewUser.recovery_destination
    );

  await env.OBA_DB
    .prepare(`
      UPDATE crew_password_reset_attempts
      SET eligible_account = ?
      WHERE request_id = ?
    `)
    .bind(
      eligibleAccount ? 1 : 0,
      requestId
    )
    .run();

  await recordCrewSecurityEvent(
    env,
    {
      eventType:
        'password_reset_requested',
      crewUserId:
        eligibleAccount
          ? Number(crewUser.crew_user_id)
          : null,
      ipHash: requestedIpHash
    }
  );

  if (!eligibleAccount) {
    return genericResponse();
  }

  const resetToken =
    createCrewPasswordResetToken();

  const tokenHash =
    await hashCrewPasswordResetToken(
      resetToken
    );

  const resetId =
    crypto.randomUUID();

  const expiresAt =
    getCrewPasswordResetExpiry();

  try {
    await env.OBA_DB.batch([
      env.OBA_DB
        .prepare(`
          UPDATE crew_password_resets
          SET revoked_at = CURRENT_TIMESTAMP
          WHERE crew_user_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(
          crewUser.crew_user_id
        ),

      env.OBA_DB
        .prepare(`
          INSERT INTO crew_password_resets (
            reset_id,
            crew_user_id,
            token_hash,
            expires_at,
            requested_ip_hash
          )
          VALUES (?, ?, ?, ?, ?)
        `)
        .bind(
          resetId,
          crewUser.crew_user_id,
          tokenHash,
          expiresAt,
          requestedIpHash
        )
    ]);
  } catch (error) {
    console.error(
      'Crew password reset request failed:',
      error
    );

    return genericResponse();
  }

  await recordCrewSecurityEvent(
    env,
    {
      eventType:
        'password_reset_token_issued',
      crewUserId:
        Number(crewUser.crew_user_id),
      resetId,
      ipHash: requestedIpHash,
      details: {
        expiresAt,
        destinationType:
          String(crewUser.recovery_destination).toLowerCase() ===
          String(crewUser.email).toLowerCase()
            ? 'primary'
            : 'backup'
      }
    }
  );

  const resetUrl =
    'https://ollysbakedassortments.com/crew/reset-password.html' +
    '?token=' +
    encodeURIComponent(resetToken);


  /* =========================================
     SEND RESET EMAIL
  ========================================== */

  try {

    await sendOBAEmail(
      env,
      {
        to: crewUser.recovery_destination,

        subject:
          'Reset your OBA Cookie Crew password',

        text: [
          'OBA Cookie Crew password reset',
          '',
          'A password reset was requested for your Cookie Crew account.',
          '',
          'Use this secure link to choose a new password:',
          resetUrl,
          '',
          `This link expires in ${CREW_PASSWORD_RESET_TTL_MINUTES} minutes and can only be used once.`,
          '',
          'If you did not request this reset, you can ignore this email.'
        ].join('\n'),

        html: `
          <!doctype html>
          <html>
            <body style="margin:0;padding:0;background:#f7f1e7;font-family:Arial,Helvetica,sans-serif;color:#3a2a20;">
              <div style="max-width:600px;margin:0 auto;padding:32px 20px;">
                <div style="background:#ffffff;border:1px solid #eadfce;border-radius:18px;padding:32px;">
                  <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8b674d;">
                    OBA Cookie Crew
                  </p>

                  <h1 style="margin:0 0 18px;font-size:28px;line-height:1.2;color:#3a2a20;">
                    Reset your password
                  </h1>

                  <p style="margin:0 0 22px;font-size:16px;line-height:1.6;">
                    A password reset was requested for your Cookie Crew account.
                  </p>

                  <p style="margin:0 0 24px;">
                    <a
                      href="${resetUrl}"
                      style="display:inline-block;background:#5b3a29;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:999px;"
                    >
                      Reset Cookie Crew Password
                    </a>
                  </p>

                  <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#6d594c;">
                    This link expires in ${CREW_PASSWORD_RESET_TTL_MINUTES} minutes and can only be used once.
                  </p>

                  <p style="margin:0;font-size:14px;line-height:1.6;color:#6d594c;">
                    If you did not request this reset, you can ignore this email.
                  </p>
                </div>
              </div>
            </body>
          </html>
        `
      }
    );

    await env.OBA_DB
      .prepare(`
        UPDATE crew_password_reset_attempts
        SET email_sent = 1
        WHERE request_id = ?
      `)
      .bind(requestId)
      .run();

    await recordCrewSecurityEvent(
      env,
      {
        eventType: 'password_reset_email_sent',
        crewUserId:
          Number(crewUser.crew_user_id),
        resetId,
        ipHash: requestedIpHash
      }
    );

    console.log(
      'Crew password reset email sent.',
      {
        resetId,
        crewUserId:
          Number(crewUser.crew_user_id),
        expiresAt
      }
    );

  } catch (error) {

    console.error(
      'Crew password reset email delivery failed.',
      {
        resetId,
        crewUserId:
          Number(crewUser.crew_user_id),
        message:
          error instanceof Error
            ? error.message
            : 'Unknown email delivery error'
      }
    );

    await recordCrewSecurityEvent(
      env,
      {
        eventType:
          'password_reset_email_delivery_failed',
        crewUserId:
          Number(crewUser.crew_user_id),
        resetId,
        ipHash: requestedIpHash
      }
    );

    /*
     * A reset link that was not delivered must not
     * remain active in D1.
     */
    try {
      await env.OBA_DB
        .prepare(`
          UPDATE crew_password_resets

          SET
            revoked_at = CURRENT_TIMESTAMP

          WHERE reset_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(resetId)
        .run();

    } catch (revokeError) {
      console.error(
        'Crew password reset revoke-after-email-failure failed:',
        {
          resetId,
          message:
            revokeError instanceof Error
              ? revokeError.message
              : 'Unknown reset revoke error'
        }
      );
    }

    /*
     * Keep the public response generic so delivery
     * failures cannot be used for account enumeration.
     */
    return genericResponse();
  }


  return genericResponse();
}


/* =========================================
   CREW RESET PASSWORD
========================================= */

if (url.pathname === '/crew/reset-password') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     PARSE REQUEST
  ========================================== */

  let body;

  try {
    body = await request.json();
  } catch {
    return Response.json(
      {
        ok: false,
        error: 'Invalid request.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  const resetToken =
    typeof body?.token === 'string'
      ? body.token.trim()
      : '';

  const newPassword =
    typeof body?.newPassword === 'string'
      ? body.newPassword
      : '';


  if (!resetToken || !newPassword) {
    return Response.json(
      {
        ok: false,
        error:
          'Reset token and new password are required.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  if (newPassword.length < 12) {
    return Response.json(
      {
        ok: false,
        error:
          'New password must be at least 12 characters.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     HASH + LOOK UP RESET TOKEN
  ========================================== */

  const tokenHash =
    await hashCrewPasswordResetToken(
      resetToken
    );

  const resetRecord =
    await env.OBA_DB
      .prepare(`
        SELECT
          r.reset_id,
          r.crew_user_id,
          r.expires_at,
          r.used_at,
          r.revoked_at,

          u.password_hash,
          u.status

        FROM crew_password_resets AS r

        INNER JOIN crew_users AS u
          ON u.crew_user_id =
             r.crew_user_id

        WHERE
          r.token_hash = ?
          AND r.used_at IS NULL
          AND r.revoked_at IS NULL
          AND datetime(r.expires_at) >
              datetime('now')
          AND u.status = 'active'

        LIMIT 1
      `)
      .bind(tokenHash)
      .first();


  if (!resetRecord) {
    await recordCrewSecurityEvent(
      env,
      {
        eventType:
          'password_reset_invalid_token',
        ipHash:
          await hashCrewLoginIp(request)
      }
    );

    return Response.json(
      {
        ok: false,
        error:
          'This password reset link is invalid or has expired.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     PREVENT PASSWORD REUSE
  ========================================== */

  const samePassword =
    await verifyCrewPassword(
      newPassword,
      resetRecord.password_hash
    );

  if (samePassword) {
    return Response.json(
      {
        ok: false,
        error:
          'New password must be different from the current password.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     HASH NEW PASSWORD
  ========================================== */

  let newPasswordHash;

  try {
    newPasswordHash =
      await hashCrewPassword(
        newPassword
      );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to reset password.'
      },
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     CHANGE PASSWORD + CONSUME TOKEN
     + REVOKE ALL CREW SESSIONS
  ========================================== */

  try {

    await env.OBA_DB.batch([

      env.OBA_DB
        .prepare(`
          UPDATE crew_users

          SET
            password_hash = ?,
            updated_at = CURRENT_TIMESTAMP

          WHERE crew_user_id = ?
            AND status = 'active'
        `)
        .bind(
          newPasswordHash,
          resetRecord.crew_user_id
        ),


      env.OBA_DB
        .prepare(`
          UPDATE crew_password_resets

          SET
            used_at = CURRENT_TIMESTAMP

          WHERE reset_id = ?
            AND used_at IS NULL
            AND revoked_at IS NULL
            AND datetime(expires_at) >
                datetime('now')
        `)
        .bind(
          resetRecord.reset_id
        ),


      /*
       * Any other outstanding reset links for
       * this Crew account become invalid too.
       */
      env.OBA_DB
        .prepare(`
          UPDATE crew_password_resets

          SET
            revoked_at = CURRENT_TIMESTAMP

          WHERE crew_user_id = ?
            AND reset_id != ?
            AND used_at IS NULL
            AND revoked_at IS NULL
        `)
        .bind(
          resetRecord.crew_user_id,
          resetRecord.reset_id
        ),


      /*
       * A successful password recovery signs
       * the Crew member out everywhere.
       */
      env.OBA_DB
        .prepare(`
          UPDATE crew_sessions

          SET
            revoked_at = CURRENT_TIMESTAMP

          WHERE crew_user_id = ?
            AND revoked_at IS NULL
        `)
        .bind(
          resetRecord.crew_user_id
        )

    ]);

  } catch (error) {

    console.error(
      'Crew password reset failed:',
      error
    );

    return Response.json(
      {
        ok: false,
        error: 'Unable to reset password.'
      },
      {
        status: 500,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  await recordCrewSecurityEvent(
    env,
    {
      eventType:
        'password_reset_completed',
      crewUserId:
        Number(resetRecord.crew_user_id),
      resetId:
        resetRecord.reset_id,
      ipHash:
        await hashCrewLoginIp(request)
    }
  );

  /* =========================================
     PASSWORD RESET COMPLETE
  ========================================== */

  return Response.json(
    {
      ok: true,
      passwordReset: true,
      authenticated: false,
      message:
        'Password reset successfully. Sign in with your new password.'
    },
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Cache-Control': 'no-store',
        'Set-Cookie':
          createExpiredCrewSessionCookie()
      }
    }
  );
}


    /* =========================================
       HEALTH CHECK
    ========================================== */
    if (url.pathname === '/health') {
      return Response.json({
        ok: true,
        service: 'oba-checkout',
        environment: 'sandbox',
        squareConfigured:
          Boolean(env.SQUARE_ACCESS_TOKEN)
      });
    }


    /* =========================================
       PUBLIC PAYMENT READINESS (NO SECRETS)
       The current checkout and browser SDK are
       sandbox-only. Fail closed on a mismatch.
    ========================================== */
    if (url.pathname === '/storefront/payment-readiness') {
      if (request.method !== 'GET') {
        return Response.json({ ok: false, error: 'Method Not Allowed' }, {
          status: 405, headers: { ...corsHeaders, 'Cache-Control': 'no-store' }
        });
      }
      const configuredEnvironment = String(env.SQUARE_ENVIRONMENT || 'sandbox').trim().toLowerCase();
      const sandboxOnly = configuredEnvironment === 'sandbox';
      const credentialsConfigured = Boolean(env.SQUARE_ACCESS_TOKEN && env.SQUARE_LOCATION_ID);
      // The public Square location ID is also embedded in the browser SDK.
      // A mismatch must fail closed before customers tokenize a card.
      const requestedLocationId = String(url.searchParams.get('locationId') || '').trim();
      const locationMatches = !requestedLocationId ||
        (credentialsConfigured && requestedLocationId === String(env.SQUARE_LOCATION_ID).trim());
      return Response.json({
        ok: true,
        environment: 'sandbox',
        ready: sandboxOnly && credentialsConfigured && locationMatches,
        reason: !sandboxOnly ? 'square_environment_mismatch' :
          !credentialsConfigured ? 'square_configuration_missing' :
          !locationMatches ? 'square_location_mismatch' : null,
        locationMatches,
        packCheckoutEnabled: String(env.ENABLE_GIRAFFE_PACK_CHECKOUT || '').toLowerCase() === 'true'
      }, { headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
    }

    /* =========================================
       SQUARE CONNECTION TEST
    ========================================== */

    if (url.pathname === '/square-test') {
      try {
        const squareResponse = await fetch(
          'https://connect.squareupsandbox.com/v2/locations',
          {
            method: 'GET',

            headers: {
              'Square-Version': '2026-01-22',
              'Authorization':
                `Bearer ${env.SQUARE_ACCESS_TOKEN}`,
              'Content-Type': 'application/json'
            }
          }
        );

        const squareData =
          await squareResponse.json();

        return Response.json({
          ok: squareResponse.ok,
          squareStatus: squareResponse.status,

          locations:
            squareData.locations?.map(location => ({
              id: location.id,
              name: location.name,
              status: location.status
            })) ?? [],

          errors:
            squareData.errors ?? []
        });

      } catch (error) {
        return Response.json(
          {
            ok: false,
            error:
              'Unable to connect to Square Sandbox.'
          },
          {
            status: 500
          }
        );
      }
    }


        /* =========================================
       SQUARE WEBHOOK
    ========================================== */

    if (url.pathname === '/square-webhook') {

      if (request.method !== 'POST') {
        return Response.json(
          {
            ok: false,
            error: 'Method Not Allowed'
          },
          {
            status: 405
          }
        );
      }

      const squareSignature =
        request.headers.get(
          'x-square-hmacsha256-signature'
        );

      if (
        !squareSignature ||
        !env.SQUARE_WEBHOOK_SIGNATURE_KEY
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Webhook signature is missing.'
          },
          {
            status: 403
          }
        );
      }

      const rawBody =
        await request.text();

      try {

        /* =========================================
           VERIFY SQUARE SIGNATURE
        ========================================== */

        const encoder =
          new TextEncoder();

        const signingKey =
          await crypto.subtle.importKey(
            'raw',
            encoder.encode(
              env.SQUARE_WEBHOOK_SIGNATURE_KEY
            ),
            {
              name: 'HMAC',
              hash: 'SHA-256'
            },
            false,
            ['sign']
          );

        const signatureBuffer =
          await crypto.subtle.sign(
            'HMAC',
            signingKey,
            encoder.encode(
              SQUARE_WEBHOOK_URL +
              rawBody
            )
          );

        const expectedSignature =
          btoa(
            String.fromCharCode(
              ...new Uint8Array(
                signatureBuffer
              )
            )
          );

        const expectedBytes =
          encoder.encode(
            expectedSignature
          );

        const receivedBytes =
          encoder.encode(
            squareSignature
          );

        let signaturesMatch =
          expectedBytes.length ===
          receivedBytes.length;

        let difference =
          expectedBytes.length ^
          receivedBytes.length;

        const comparisonLength =
          Math.max(
            expectedBytes.length,
            receivedBytes.length
          );

        for (
          let i = 0;
          i < comparisonLength;
          i++
        ) {
          difference |=
            (expectedBytes[i] ?? 0) ^
            (receivedBytes[i] ?? 0);
        }

        signaturesMatch =
          signaturesMatch &&
          difference === 0;

        if (!signaturesMatch) {
          console.warn(
            'Rejected invalid Square webhook signature.'
          );

          return Response.json(
            {
              ok: false,
              error:
                'Invalid webhook signature.'
            },
            {
              status: 403
            }
          );
        }


        /* =========================================
           PARSE EVENT
        ========================================== */

        let event;

        try {
          event =
            JSON.parse(rawBody);
        } catch (error) {
          return Response.json(
            {
              ok: false,
              error:
                'Webhook body is not valid JSON.'
            },
            {
              status: 400
            }
          );
        }

        const eventId =
          typeof event.event_id === 'string'
            ? event.event_id
            : '';

        const eventType =
          typeof event.type === 'string'
            ? event.type
            : '';

        const payment =
          event.data?.object?.payment;

        const squarePaymentId =
          typeof payment?.id === 'string'
            ? payment.id
            : null;

        const squareOrderId =
          typeof payment?.order_id === 'string'
            ? payment.order_id
            : null;

        const paymentStatus =
          typeof payment?.status === 'string'
            ? payment.status
            : null;

        console.log(
          'Verified Square webhook received.',
          {
            eventId,
            type: eventType,
            paymentId:
              squarePaymentId,
            orderId:
              squareOrderId,
            paymentStatus
          }
        );


        // Isolated Owner Sandbox acceptance payments must never write to production D1.
        // The acceptance payment route verifies and settles them using OBA_ACCEPTANCE_DB.
        if (typeof payment?.reference_id === 'string' &&
            payment.reference_id.startsWith('oba-acceptance-')) {
          return Response.json({ok:true,ignored:true,acceptanceOnly:true},{status:200});
        }
        // Defensive fallback if Square omits reference_id from a webhook payload.
        if (squareOrderId && env.OBA_ACCEPTANCE_DB) {
          const acceptanceOrder = await env.OBA_ACCEPTANCE_DB.prepare(
            'SELECT checkout_attempt_id FROM checkout_attempts WHERE square_order_id=? LIMIT 1'
          ).bind(squareOrderId).first().catch(error => {
            console.error('Cannot verify Sandbox acceptance webhook isolation',error);
            return null;
          });
          if (acceptanceOrder) {
            return Response.json({ok:true,ignored:true,acceptanceOnly:true},{status:200});
          }
        }

        /* =========================================
           IGNORE NON-PAYMENT EVENTS
        ========================================== */

        if (eventType !== 'payment.updated') {
          return Response.json(
            {
              ok: true,
              ignored: true
            },
            {
              status: 200
            }
          );
        }

        if (!eventId) {
          console.error(
            'Verified Square webhook is missing event_id.'
          );

          return Response.json(
            {
              ok: false,
              error:
                'Webhook event ID is missing.'
            },
            {
              status: 400
            }
          );
        }


        /* =========================================
           WEBHOOK EVENT IDEMPOTENCY
        ========================================== */

        const webhookInsert =
          await env.OBA_DB
            .prepare(`
              INSERT OR IGNORE INTO square_webhook_events (
                event_id,
                event_type,
                square_payment_id,
                square_order_id,
                payment_status,
                processing_status
              )
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              eventId,
              eventType,
              squarePaymentId,
              squareOrderId,
              paymentStatus,
              'received'
            )
            .run();

        if (
          webhookInsert.meta?.changes === 0
        ) {
          const existingWebhookEvent =
            await env.OBA_DB
              .prepare(`
                SELECT processing_status
                FROM square_webhook_events
                WHERE event_id = ?
                LIMIT 1
              `)
              .bind(eventId)
              .first();

          if (
            existingWebhookEvent
              ?.processing_status ===
              'processed'
          ) {
            return Response.json(
              {
                ok: true,
                duplicate: true
              },
              {
                status: 200
              }
            );
          }
        }


        /* =========================================
           REQUIRE PAYMENT IDENTIFIERS
        ========================================== */

        if (
          !squarePaymentId ||
          !squareOrderId ||
          !paymentStatus
        ) {
          await env.OBA_DB
            .prepare(`
              UPDATE square_webhook_events
              SET
                processing_status = ?,
                processed_at = CURRENT_TIMESTAMP
              WHERE event_id = ?
            `)
            .bind(
              'ignored_incomplete',
              eventId
            )
            .run();

          return Response.json(
            {
              ok: true,
              ignored: true
            },
            {
              status: 200
            }
          );
        }


        /* =========================================
           UPDATE GENERAL CHECKOUT PAYMENT STATE
        ========================================== */

        const checkoutAttempt =
          await env.OBA_DB
            .prepare(`
              SELECT
                checkout_attempt_id,
                fulfillment_type,
                square_order_id,
                square_payment_id,
                payment_status,
                checkout_status

              FROM checkout_attempts

              WHERE
                square_order_id = ?

              LIMIT 1
            `)
            .bind(squareOrderId)
            .first();

        if (checkoutAttempt) {

          await env.OBA_DB
            .prepare(`
              UPDATE checkout_attempts

              SET
                square_payment_id =
                  COALESCE(
                    square_payment_id,
                    ?
                  ),

                payment_status =
                  CASE
                    WHEN payment_status = 'COMPLETED'
                    THEN 'COMPLETED'
                    ELSE ?
                  END,

                /*
                 * Webhooks can overlap the checkout request or arrive again
                 * after inventory conversion. Never downgrade a settled
                 * checkout to pending (or erase a documented exception).
                 * Check the D1 reservation as the authoritative evidence.
                 */
                checkout_status =
                  CASE
                    WHEN checkout_status = 'completed'
                    THEN 'completed'
                    WHEN ? = 'COMPLETED' AND EXISTS (
                      SELECT 1 FROM cart_reservations AS r
                      WHERE r.checkout_attempt_id = checkout_attempts.checkout_attempt_id
                        AND r.square_order_id = checkout_attempts.square_order_id
                        AND r.status = 'converted'
                    )
                    THEN 'completed'
                    WHEN checkout_status = 'inventory_reconciliation_failed'
                    THEN 'inventory_reconciliation_failed'
                    WHEN ? = 'COMPLETED'
                    THEN 'payment_completed_inventory_pending'
                    ELSE 'payment_updated'
                  END,

                updated_at =
                  CURRENT_TIMESTAMP

              WHERE
                checkout_attempt_id = ?
                AND square_order_id = ?
                AND (
                  square_payment_id IS NULL
                  OR square_payment_id = ?
                )
            `)
            .bind(
              squarePaymentId,
              paymentStatus,
              paymentStatus,
              paymentStatus,
              checkoutAttempt.checkout_attempt_id,
              squareOrderId,
              squarePaymentId
            )
            .run();
        }


        /* =========================================
           GENERAL INVENTORY RECONCILIATION
        ========================================== */

        /*
         * Inventory reconciliation is intentionally
         * independent of delivery recovery.
         *
         * Pickup and delivery orders both use the
         * same cart reservation inventory system.
         *
         * Therefore a COMPLETED Square payment must
         * attempt to convert its linked reservation
         * before any delivery-specific processing.
         */
        if (paymentStatus === 'COMPLETED') {

          const paidReservation =
            await env.OBA_DB
              .prepare(`
                SELECT
                  reservation_id,
                  cart_id,
                  drop_id,
                  status,
                  checkout_attempt_id,
                  square_order_id

                FROM cart_reservations

                WHERE
                  square_order_id = ?

                LIMIT 1
              `)
              .bind(squareOrderId)
              .first();


          /*
           * No reservation means this payment does
           * not belong to the inventory reservation
           * system currently being reconciled.
           *
           * Do NOT fail here solely because there
           * is no reservation. Delivery recovery
           * may still have legitimate work to do.
           */
          if (paidReservation) {

            if (
              paidReservation.status !==
              'converted'
            ) {

              if (
                paidReservation.status !==
                'active'
              ) {
                console.error(
                  'CRITICAL: Completed Square payment is linked to a reservation in an unexpected state.',
                  {
                    eventId,
                    squareOrderId,
                    squarePaymentId,
                    reservationId:
                      paidReservation.reservation_id,
                    reservationStatus:
                      paidReservation.status
                  }
                );

                await env.OBA_DB
                  .prepare(`
                    UPDATE square_webhook_events
                    SET
                      processing_status = ?,
                      processed_at = CURRENT_TIMESTAMP
                    WHERE event_id = ?
                  `)
                  .bind(
                    'inventory_reconciliation_failed',
                    eventId
                  )
                  .run();

                await env.OBA_DB.prepare(`
                  UPDATE checkout_attempts
                  SET checkout_status = 'inventory_reconciliation_failed',
                      updated_at = CURRENT_TIMESTAMP
                  WHERE square_order_id = ?
                    AND payment_status = 'COMPLETED'
                    AND checkout_status != 'completed'
                `).bind(squareOrderId).run();

                return Response.json(
                  {
                    ok: false,
                    error:
                      'Completed payment inventory reconciliation failed.'
                  },
                  {
                    status: 500
                  }
                );
              }


              const paidItemsResult =
                await env.OBA_DB
                  .prepare(`
                    SELECT
                      ri.inventory_item_id,
                      ri.quantity

                    FROM cart_reservation_items AS ri

                    WHERE
                      ri.reservation_id = ?

                    ORDER BY
                      ri.inventory_item_id
                  `)
                  .bind(
                    paidReservation.reservation_id
                  )
                  .all();

              const paidItems =
                paidItemsResult.results ?? [];

              if (paidItems.length === 0) {
                console.error(
                  'CRITICAL: Completed Square payment reservation contains no inventory items.',
                  {
                    eventId,
                    squareOrderId,
                    squarePaymentId,
                    reservationId:
                      paidReservation.reservation_id
                  }
                );

                await env.OBA_DB
                  .prepare(`
                    UPDATE square_webhook_events
                    SET
                      processing_status = ?,
                      processed_at = CURRENT_TIMESTAMP
                    WHERE event_id = ?
                  `)
                  .bind(
                    'inventory_reconciliation_failed',
                    eventId
                  )
                  .run();

                await env.OBA_DB.prepare(`
                  UPDATE checkout_attempts
                  SET checkout_status = 'inventory_reconciliation_failed',
                      updated_at = CURRENT_TIMESTAMP
                  WHERE square_order_id = ?
                    AND payment_status = 'COMPLETED'
                    AND checkout_status != 'completed'
                `).bind(squareOrderId).run();

                return Response.json(
                  {
                    ok: false,
                    error:
                      'Completed payment inventory reconciliation failed.'
                  },
                  {
                    status: 500
                  }
                );
              }


              const conversionStatements = [];

              for (
                const paidItem of paidItems
              ) {

                const quantity =
                  Number(
                    paidItem.quantity
                  );

                const inventoryItemId =
                  Number(
                    paidItem
                      .inventory_item_id
                  );

                if (
                  !Number.isInteger(quantity) ||
                  quantity < 1 ||
                  !Number.isInteger(
                    inventoryItemId
                  )
                ) {
                  throw new Error(
                    'Webhook reservation contains invalid inventory data.'
                  );
                }

                // 00C: consume only stock assigned to Online Orders.


                conversionStatements.push(env.OBA_DB.prepare(`


                  UPDATE inventory_allocations SET quantity_allocated = quantity_allocated - ?, updated_at=CURRENT_TIMESTAMP


                  WHERE inventory_item_id=? AND status='active'


                    AND location_id=(SELECT location_id FROM inventory_locations WHERE location_type='online' AND status='active' ORDER BY location_id LIMIT 1)


                    AND quantity_allocated >= ?


                    AND EXISTS (SELECT 1 FROM cart_reservations WHERE reservation_id=? AND status='active' AND square_order_id=?)


                `).bind(quantity,inventoryItemId,quantity,paidReservation.reservation_id,squareOrderId));


                conversionStatements.push(env.OBA_DB.prepare(`


                  INSERT INTO inventory_movements(inventory_item_id,movement_type,from_location_id,quantity,reason,reference_type,reference_id,created_by)


                  VALUES (CASE WHEN changes()=1 THEN ? ELSE NULL END, 'sale', (SELECT location_id FROM inventory_locations WHERE location_type='online' AND status='active' ORDER BY location_id LIMIT 1), ?, 'Square completed payment', 'square_order', ?, 'checkout')


                `).bind(inventoryItemId,quantity,squareOrderId));


                conversionStatements.push(
                  env.OBA_DB
                    .prepare(`
                      UPDATE inventory_items

                      SET
                        quantity_sold =
                          quantity_sold + ?,

                        updated_at =
                          CURRENT_TIMESTAMP

                      WHERE
                        inventory_item_id = ?
                        AND drop_id = ?
                    `)
                    .bind(
                      quantity,
                      inventoryItemId,
                      paidReservation.drop_id
                    )
                );
              }


              /*
               * This final status transition is
               * protected by the database trigger:
               *
               * prevent_invalid_reservation_conversion
               *
               * quantity_sold is independently
               * protected by:
               *
               * prevent_inventory_overselling
               */
              conversionStatements.push(
                env.OBA_DB
                  .prepare(`
                    UPDATE cart_reservations

                    SET
                      status = 'converted',
                      updated_at =
                        CURRENT_TIMESTAMP

                    WHERE
                      reservation_id = ?
                      AND square_order_id = ?
                      AND status = 'active'
                  `)
                  .bind(
                    paidReservation.reservation_id,
                    squareOrderId
                  )
              );


              try {
                await env.OBA_DB.batch(
                  conversionStatements
                );
              } catch (conversionError) {

                console.error(
                  'CRITICAL: Square webhook could not convert paid reservation to sold inventory.',
                  {
                    eventId,
                    squareOrderId,
                    squarePaymentId,
                    reservationId:
                      paidReservation.reservation_id,

                    error:
                      conversionError instanceof Error
                        ? conversionError.message
                        : String(
                            conversionError
                          )
                  }
                );

                await env.OBA_DB
                  .prepare(`
                    UPDATE square_webhook_events
                    SET
                      processing_status = ?,
                      processed_at = CURRENT_TIMESTAMP
                    WHERE event_id = ?
                  `)
                  .bind(
                    'inventory_reconciliation_failed',
                    eventId
                  )
                  .run();

                await env.OBA_DB.prepare(`
                  UPDATE checkout_attempts
                  SET checkout_status = 'inventory_reconciliation_failed',
                      updated_at = CURRENT_TIMESTAMP
                  WHERE square_order_id = ?
                    AND payment_status = 'COMPLETED'
                    AND checkout_status != 'completed'
                `).bind(squareOrderId).run();

                return Response.json(
                  {
                    ok: false,
                    error:
                      'Completed payment inventory reconciliation failed.'
                  },
                  {
                    status: 500
                  }
                );
              }
            }


            /* =========================================
               VERIFY INVENTORY CONVERSION
            ========================================== */

            const convertedReservation =
              await env.OBA_DB
                .prepare(`
                  SELECT
                    reservation_id,
                    status,
                    checkout_attempt_id,
                    square_order_id

                  FROM cart_reservations

                  WHERE
                    reservation_id = ?
                    AND square_order_id = ?

                  LIMIT 1
                `)
                .bind(
                  paidReservation.reservation_id,
                  squareOrderId
                )
                .first();

            if (
              !convertedReservation ||
              convertedReservation.status !==
                'converted'
            ) {
              console.error(
                'CRITICAL: Square webhook inventory conversion could not be verified.',
                {
                  eventId,
                  squareOrderId,
                  squarePaymentId,
                  reservationId:
                    paidReservation.reservation_id
                }
              );

              await env.OBA_DB
                .prepare(`
                  UPDATE square_webhook_events
                  SET
                    processing_status = ?,
                    processed_at = CURRENT_TIMESTAMP
                  WHERE event_id = ?
                `)
                .bind(
                  'inventory_reconciliation_failed',
                  eventId
                )
                .run();

                await env.OBA_DB.prepare(`
                  UPDATE checkout_attempts
                  SET checkout_status = 'inventory_reconciliation_failed', updated_at = CURRENT_TIMESTAMP
                  WHERE square_order_id = ? AND payment_status = 'COMPLETED'
                    AND checkout_status != 'completed'
                `).bind(squareOrderId).run();

              return Response.json(
                {
                  ok: false,
                  error:
                    'Completed payment inventory reconciliation could not be verified.'
                },
                {
                  status: 500
                }
              );
            }
          }
        }


        if (paymentStatus === 'COMPLETED' && paidReservation) {
          await env.OBA_DB.prepare(`
            UPDATE checkout_attempts
            SET checkout_status = 'completed', updated_at = CURRENT_TIMESTAMP
            WHERE square_order_id = ? AND payment_status = 'COMPLETED'
              AND EXISTS (
                SELECT 1 FROM cart_reservations
                WHERE reservation_id = ? AND status = 'converted'
              )
          `).bind(squareOrderId, paidReservation.reservation_id).run();
        }

        /* =========================================
           DELIVERY-SPECIFIC RECONCILIATION
        ========================================== */

        /*
         * Inventory processing above applies to
         * BOTH pickup and delivery.
         *
         * Everything below this point is the
         * existing delivery recovery workflow.
         */
        const recoveryRecord =
          await env.OBA_DB
            .prepare(`
              SELECT *
              FROM delivery_checkout_recovery
              WHERE
                square_order_id = ?
                OR square_payment_id = ?
              LIMIT 1
            `)
            .bind(
              squareOrderId,
              squarePaymentId
            )
            .first();


        /*
         * A pickup order normally has no delivery
         * recovery record.
         *
         * That is no longer an error and must not
         * prevent inventory reconciliation.
         */
        if (!recoveryRecord) {

          await env.OBA_DB
            .prepare(`
              UPDATE square_webhook_events
              SET
                processing_status = ?,
                processed_at =
                  CURRENT_TIMESTAMP
              WHERE event_id = ?
            `)
            .bind(
              'processed',
              eventId
            )
            .run();

          return Response.json(
            {
              ok: true,
              inventoryReconciled:
                paymentStatus ===
                'COMPLETED'
            },
            {
              status: 200
            }
          );
        }


        await env.OBA_DB
          .prepare(`
            UPDATE delivery_checkout_recovery
            SET
              square_payment_id = ?,
              payment_status = ?,
              recovery_status = ?,
              updated_at =
                CURRENT_TIMESTAMP
            WHERE checkout_id = ?
          `)
          .bind(
            squarePaymentId,
            paymentStatus,
            paymentStatus === 'COMPLETED'
              ? 'payment_completed'
              : 'payment_updated',
            recoveryRecord.checkout_id
          )
          .run();


        if (paymentStatus === 'COMPLETED') {

          await env.OBA_DB
            .prepare(`
              INSERT OR IGNORE INTO delivery_orders (
                square_order_id,
                square_payment_id,
                recipient_first_name,
                recipient_last_name,
                email,
                phone,
                address,
                city,
                zip,
                delivery_date,
                delivery_window,
                delivery_notes,
                order_notes,
                delivery_fee_cents,
                distance_meters,
                distance_miles,
                route_duration,
                status
              )
              VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?, ?, ?, ?
              )
            `)
            .bind(
              squareOrderId,
              squarePaymentId,
              recoveryRecord
                .recipient_first_name,
              recoveryRecord
                .recipient_last_name,
              recoveryRecord.email,
              recoveryRecord.phone,
              recoveryRecord.address,
              recoveryRecord.city,
              recoveryRecord.zip,
              recoveryRecord.delivery_date,
              recoveryRecord.delivery_window,
              recoveryRecord.delivery_notes,
              recoveryRecord.order_notes,
              recoveryRecord.delivery_fee_cents,
              recoveryRecord.distance_meters,
              recoveryRecord.distance_miles,
              recoveryRecord.route_duration,
              'pending'
            )
            .run();


          const operationalDeliveryOrder =
            await env.OBA_DB
              .prepare(`
                SELECT
                  square_order_id,
                  square_payment_id,
                  status

                FROM delivery_orders

                WHERE
                  square_order_id = ?

                LIMIT 1
              `)
              .bind(squareOrderId)
              .first();


          if (!operationalDeliveryOrder) {

            console.error(
              'CRITICAL: Completed Square payment could not be reconciled to an operational delivery order.',
              {
                eventId,
                checkoutId:
                  recoveryRecord.checkout_id,
                squareOrderId,
                squarePaymentId
              }
            );

            await env.OBA_DB
              .prepare(`
                UPDATE delivery_checkout_recovery
                SET
                  recovery_status = ?,
                  updated_at =
                    CURRENT_TIMESTAMP
                WHERE checkout_id = ?
              `)
              .bind(
                'reconciliation_failed',
                recoveryRecord.checkout_id
              )
              .run();

            await env.OBA_DB
              .prepare(`
                UPDATE square_webhook_events
                SET
                  processing_status = ?,
                  processed_at =
                    CURRENT_TIMESTAMP
                WHERE event_id = ?
              `)
              .bind(
                'reconciliation_failed',
                eventId
              )
              .run();

            return Response.json(
              {
                ok: false,
                error:
                  'Completed payment could not be reconciled to the delivery order.'
              },
              {
                status: 500
              }
            );
          }


          await env.OBA_DB
            .prepare(`
              UPDATE delivery_checkout_recovery
              SET
                recovery_status = ?,
                updated_at =
                  CURRENT_TIMESTAMP
              WHERE checkout_id = ?
            `)
            .bind(
              'reconciled',
              recoveryRecord.checkout_id
            )
            .run();
        }


        /* =========================================
           WEBHOOK COMPLETE
        ========================================== */

        await env.OBA_DB
          .prepare(`
            UPDATE square_webhook_events
            SET
              processing_status = ?,
              processed_at =
                CURRENT_TIMESTAMP
            WHERE event_id = ?
          `)
          .bind(
            'processed',
            eventId
          )
          .run();

        return Response.json(
          {
            ok: true
          },
          {
            status: 200
          }
        );


      } catch (error) {

        console.error(
          'Square webhook processing error:',
          error
        );

        return Response.json(
          {
            ok: false,
            error:
              'Unable to process webhook.'
          },
          {
            status: 500
          }
        );
      }
    }


    /* =========================================
       GOOGLE ROUTES CONNECTION TEST
    ========================================== */

    if (url.pathname === '/routes-test') {
      try {
        const routesResponse = await fetch(
          'https://routes.googleapis.com/directions/v2:computeRoutes',
          {
            method: 'POST',

            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key':
                env.GOOGLE_MAPS_API_KEY,
              'X-Goog-FieldMask':
                'routes.distanceMeters,routes.duration'
            },

            body: JSON.stringify({
              origin: {
                address:
                  'La Mesa, CA 91942'
              },

              destination: {
                address:
                  'Grossmont Center, La Mesa, CA 91942'
              },

              travelMode: 'DRIVE',
              routingPreference:
                'TRAFFIC_UNAWARE'
            })
          }
        );

        const routesData =
          await routesResponse.json();

        return Response.json({
          ok: routesResponse.ok,
          googleStatus:
            routesResponse.status,

          distanceMeters:
            routesData.routes?.[0]
              ?.distanceMeters ?? null,

          duration:
            routesData.routes?.[0]
              ?.duration ?? null,

          error:
            routesData.error ?? null
        });

      } catch (error) {
        console.error(
          'Google Routes test error:',
          error
        );

        return Response.json(
          {
            ok: false,
            error:
              'Unable to connect to Google Routes API.'
          },
          {
            status: 500
          }
        );
      }
    }

/* =========================================
   CREW INVENTORY OVERVIEW
========================================= */
    // PHASE 01G: Native catalog endpoints. Existing Crew cookie + RBAC; never affect checkout or stock.
    // Explicit pricing approval; never modifies inventory, reservations or legacy checkout prices.
    if (url.pathname === '/crew/products/pricing') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const reply=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return reply({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return reply({ok:false,error:'Origin not allowed'},403);
      const session=await getCrewSession(request,env);
      if(!session)return reply({ok:false,error:'Crew authentication required'},401);
      const denied=await requireCrewAccessPermission(env,session,'products.manage',corsHeaders);
      if(denied)return denied;
      let body;try{const raw=await request.text();if(raw.length>4096)return reply({ok:false,error:'Request too large'},413);body=JSON.parse(raw);}catch{return reply({ok:false,error:'Invalid JSON'},400);}
      if(!body||typeof body.productId!=='string'||!(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).test(body.productId)||
        !['regular','specialty','unclassified'].includes(body.classification)||![0,1].includes(body.unitPriceApproved)||
        !(body.unitPriceCents===null||(Number.isInteger(body.unitPriceCents)&&body.unitPriceCents>=0&&body.unitPriceCents<=10000))||
        (body.unitPriceApproved===1&&(body.classification==='unclassified'||!body.unitPriceCents))||
        typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>500||!body.expected)
        return reply({ok:false,error:'Invalid classification, price, approval, baseline or reason'},400);
      try{
        const prior=await env.OBA_DB.prepare(`SELECT classification,unit_price_cents AS unitPriceCents,unit_price_approved AS unitPriceApproved,status,product_kind AS productKind FROM commerce_products WHERE product_id=?`).bind(body.productId).first();
        if(!prior)return reply({ok:false,error:'Unknown product'},404);
        if(prior.status!=='active'||prior.productKind!=='cookie')return reply({ok:false,error:'Only active cookies can be priced here'},409);
        const before={classification:prior.classification,unitPriceCents:prior.unitPriceCents,unitPriceApproved:Number(prior.unitPriceApproved)};
        if(Object.keys(before).some(k=>before[k]!==body.expected[k]))return reply({ok:false,error:'Pricing changed; refresh and review before saving'},409);
        const after={classification:body.classification,unitPriceCents:body.unitPriceCents,unitPriceApproved:body.unitPriceApproved};
        // Audit INSERT selects only a matching baseline, in the same atomic batch as the conditional update.
        const predicate="product_id=? AND classification=? AND unit_price_cents IS ? AND unit_price_approved=? AND status='active' AND product_kind='cookie'";
        const args=[body.productId,before.classification,before.unitPriceCents,before.unitPriceApproved];
        const batch=await env.OBA_DB.batch([
          env.OBA_DB.prepare(`INSERT INTO crew_security_events(event_id,event_type,crew_user_id,details_json) SELECT ?,?,?,? FROM commerce_products WHERE ${predicate}`).bind(crypto.randomUUID(),'crew_product_pricing_updated',Number(session.crewUserId),JSON.stringify({productId:body.productId,before,after,reason:body.reason.trim()}),...args),
          env.OBA_DB.prepare(`UPDATE commerce_products SET classification=?,unit_price_cents=?,unit_price_approved=?,updated_at=CURRENT_TIMESTAMP WHERE ${predicate}`).bind(after.classification,after.unitPriceCents,after.unitPriceApproved,...args)
        ]);
        if(batch[1]?.meta?.changes!==1)return reply({ok:false,error:'Pricing changed; refresh and review before saving'},409);
        return reply({ok:true,productId:body.productId});
      }catch(error){console.error('Catalog pricing save failed',error);return reply({ok:false,error:'Pricing save failed'},503);}
    }

    if (url.pathname === '/crew/products' || url.pathname === '/crew/products/metadata') {
      const headers = { ...corsHeaders, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      const reply = (data, status = 200) => Response.json(data, { status, headers });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const isList = url.pathname === '/crew/products';
      if (request.method !== (isList ? 'GET' : 'POST')) return reply({ok:false,error:'Method Not Allowed'},405);
      // The frontend runs on the production website; the staging Worker is tested independently.
      // Reject cross-site POSTs even if a browser sends a valid session cookie.
      if (!isList && request.headers.get('Origin') !== 'https://ollysbakedassortments.com' && request.headers.get('Origin') !== 'https://www.ollysbakedassortments.com' && request.headers.get('Origin') !== url.origin) {
        return reply({ok:false,error:'Origin not allowed'},403);
      }
      const crewSession = await getCrewSession(request,env);
      if (!crewSession) return reply({ok:false,error:'Crew authentication required'},401);
      const denied = await requireCrewAccessPermission(env,crewSession,isList?'products.view':'products.manage',corsHeaders);
      if (denied) return denied;
      if (isList) {
        try {
          const rows = await env.OBA_DB.prepare(`SELECT product_id AS productId, oba_product_id AS obaProductId,
            name,classification,editorial_type AS editorialType,product_kind AS productKind,
            unit_price_cents AS unitPriceCents,unit_price_approved AS unitPriceApproved,
            price_source_cents AS referencePriceCents,status,published,slug,image_path AS imagePath,
            featured_priority AS featuredPriority,date_added AS dateAdded,
            google_description AS googleDescription,hotplate_description AS hotplateDescription,
            website_description AS websiteDescription,social_description AS socialDescription,
            ingredients,allergens,reference_availability AS referenceAvailability
            FROM commerce_products ORDER BY COALESCE(featured_priority,999999),name`).all();
          return reply({ok:true,products:rows.results||[]});
        } catch (error) {
          console.error('Native Crew products load failed',error);
          return reply({ok:false,error:'Catalog database is not ready. Check the Phase 01C production migration.'},503);
        }
      }
      const size = Number(request.headers.get('Content-Length')||0);
      if (size > 70000) return reply({ok:false,error:'Request too large'},413);
      let body;
      try { body = await request.json(); } catch { return reply({ok:false,error:'Invalid JSON'},400); }
      const fieldNames = ['name','editorialType','productKind','slug','imagePath','featuredPriority','dateAdded','published','googleDescription','hotplateDescription','websiteDescription','socialDescription','ingredients','allergens'];
      if (!body || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(body.productId||'')) || fieldNames.some(k=>!Object.hasOwn(body,k))) return reply({ok:false,error:'Invalid metadata payload'},400);
      if (!['cookie','treat'].includes(body.productKind) || ![0,1].includes(body.published) ||
        !(body.featuredPriority===null || (Number.isInteger(body.featuredPriority)&&body.featuredPriority>=0&&body.featuredPriority<=9999))) return reply({ok:false,error:'Invalid product kind, publication state or priority'},400);
      for (const field of fieldNames.filter(k=>!['featuredPriority','published'].includes(k))) {
        if (typeof body[field] !== 'string' || body[field].length > 8000) return reply({ok:false,error:'Invalid field '+field},400);
      }
      if (!body.name.trim()||body.name.length>160||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug)||body.slug.length>160||
        (body.dateAdded!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(body.dateAdded))) return reply({ok:false,error:'Invalid name, slug or date'},400);
      try {
        const previous = await env.OBA_DB.prepare('SELECT product_id,name,slug,published,featured_priority FROM commerce_products WHERE product_id=?').bind(body.productId).first();
        if (!previous) return reply({ok:false,error:'Unknown product'},404);
        const result=await env.OBA_DB.prepare(`UPDATE commerce_products SET name=?,editorial_type=?,product_kind=?,slug=?,image_path=?,featured_priority=?,date_added=?,published=?,google_description=?,hotplate_description=?,website_description=?,social_description=?,ingredients=?,allergens=?,updated_at=CURRENT_TIMESTAMP WHERE product_id=?`)
          .bind(body.name.trim(),body.editorialType,body.productKind,body.slug,body.imagePath,body.featuredPriority,body.dateAdded||null,body.published,body.googleDescription,body.hotplateDescription,body.websiteDescription,body.socialDescription,body.ingredients,body.allergens,body.productId).run();
        if (!result.success) return reply({ok:false,error:'Save did not complete'},500);
        try {await recordCrewSecurityEvent(env,{eventType:'crew_product_metadata_updated',crewUserId:Number(crewSession.crewUserId),details:{productId:body.productId,before:{name:previous.name,slug:previous.slug,published:previous.published,featuredPriority:previous.featured_priority},after:{name:body.name,slug:body.slug,published:body.published,featuredPriority:body.featuredPriority}}});}catch(e){console.error('Catalog audit event failed',e)}
        return reply({ok:true,productId:body.productId});
      } catch (error) { console.error('Native Crew product save failed',error);return reply({ok:false,error:'Catalog save failed'},500); }
    }


    // PHASE 02D: Initialize zero-stock inventory items for an existing linked draft.
    // This creates no physical stock, allocations or movements; uses existing /inventory/baked
    // and /inventory/transfer endpoints for all subsequent quantity changes.
    if (url.pathname === '/crew/weekly-drops/inventory/prepare') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const respond=(value,status=200)=>Response.json(value,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return respond({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return respond({ok:false,error:'Origin not allowed'},403);
      const session=await getCrewSession(request,env);
      if(!session)return respond({ok:false,error:'Crew authentication required'},401);
      for(const permission of ['products.manage','inventory.manage']){
        const denied=await requireCrewAccessPermission(env,session,permission,corsHeaders);
        if(denied)return denied;
      }
      const raw=await request.text();if(raw.length>2000)return respond({ok:false,error:'Request too large'},413);
      let body;try{body=JSON.parse(raw)}catch{return respond({ok:false,error:'Invalid JSON'},400)}
      const planningId=String(body?.planningDropId||'');
      if(!/^wd-[a-f0-9-]{36}$/.test(planningId))return respond({ok:false,error:'Invalid weekly menu'},400);
      try {
        const link=await env.OBA_DB.prepare(`SELECT l.inventory_drop_id AS inventoryId,d.status AS inventoryStatus,p.status AS planningStatus
          FROM commerce_weekly_inventory_links l JOIN inventory_drops d ON d.drop_id=l.inventory_drop_id
          JOIN commerce_weekly_drops p ON p.drop_id=l.planning_drop_id WHERE l.planning_drop_id=?`).bind(planningId).first();
        if(!link)return respond({ok:false,error:'Create and link an inventory drop first'},409);
        if(link.inventoryStatus!=='draft'||link.planningStatus==='archived')return respond({ok:false,error:'Preparation only allowed for linked draft inventory and non-archived menu'},409);
        const result=await env.OBA_DB.prepare(`SELECT c.product_id AS productId,c.name,c.product_kind AS productKind
          FROM commerce_weekly_drop_products p JOIN commerce_products c ON c.product_id=p.product_id
          WHERE p.drop_id=? ORDER BY p.sort_order,p.product_id`).bind(planningId).all();
        const products=(result.results||[]).filter(p=>p.productKind==='cookie');
        if(!products.length||products.length>60)return respond({ok:false,error:'Weekly menu needs 1–60 cookie flavors'},400);
        const columnResult=await env.OBA_DB.prepare('PRAGMA table_info(inventory_items)').all();
        const columns=columnResult.results||[],byName=new Map(columns.map(c=>[c.name,c]));
        const vals={drop_id:link.inventoryId,product_id:'',product_name:'',quantity_total:0,quantity_sold:0,status:'active'};
        if(['drop_id','product_id','product_name','quantity_total','quantity_sold','status'].some(k=>!byName.has(k)))return respond({ok:false,error:'Inventory item schema incompatible; no changes made'},503);
        const writeColumns=Object.keys(vals).filter(k=>byName.has(k));
        const missing=columns.filter(c=>Number(c.notnull)===1&&c.dflt_value==null&&Number(c.pk)!==1&&!writeColumns.includes(c.name));
        if(missing.length)return respond({ok:false,error:'Inventory schema requires additional fields; no changes made'},503);
        // Conditional inserts preserve existing quantities and are idempotent on rerun.
        const commands=products.map(p=>env.OBA_DB.prepare(`INSERT INTO inventory_items (${writeColumns.join(',')})
          SELECT ${writeColumns.map(()=>'?').join(',')} WHERE NOT EXISTS
          (SELECT 1 FROM inventory_items WHERE drop_id=? AND product_id=?)`)
          .bind(...writeColumns.map(c=>c==='product_id'?p.productId:c==='product_name'?p.name:vals[c]),link.inventoryId,p.productId));
        const outcomes=await env.OBA_DB.batch(commands);
        const created=outcomes.reduce((n,r)=>n+Number(r.meta?.changes||0),0);
        try{await recordCrewSecurityEvent(env,{eventType:'crew_weekly_inventory_prepared',crewUserId:Number(session.crewUserId),details:{planningDropId:planningId,inventoryDropId:link.inventoryId,newItems:created}})}catch(e){console.error('Inventory preparation audit failed',e)}
        return respond({ok:true,created,selected:products.length,inventoryDropId:link.inventoryId,physicalStockChanged:false,checkoutChanged:false});
      }catch(err){console.error('Weekly inventory preparation failed',err);return respond({ok:false,error:'Could not prepare inventory records. No quantities were intentionally changed.'},409)}
    }

    // PHASE 02C: Atomically create an EMPTY draft physical inventory drop and link it.
    // Never creates inventory_items/allocations, activates checkout, or changes stock.
    if (url.pathname === '/crew/weekly-drops/inventory/create-draft') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const respond=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return respond({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return respond({ok:false,error:'Origin not allowed'},403);
      const session=await getCrewSession(request,env);
      if(!session)return respond({ok:false,error:'Crew authentication required'},401);
      for(const permission of ['products.manage','inventory.manage']){
        const denied=await requireCrewAccessPermission(env,session,permission,corsHeaders);
        if(denied)return denied;
      }
      const size=Number(request.headers.get('Content-Length')||0);
      if(size>2000)return respond({ok:false,error:'Request too large'},413);
      const raw=await request.text();
      if(raw.length>2000)return respond({ok:false,error:'Request too large'},413);
      let body;try{body=JSON.parse(raw)}catch{return respond({ok:false,error:'Invalid JSON'},400)}
      const planningId=String(body?.planningDropId||'');
      if(!/^wd-[a-f0-9-]{36}$/.test(planningId))return respond({ok:false,error:'Invalid saved weekly menu'},400);
      try{
        const planned=await env.OBA_DB.prepare(`SELECT drop_id,title,status,sales_start_at,sales_end_at,pickup_start_date,pickup_end_date FROM commerce_weekly_drops WHERE drop_id=?`).bind(planningId).first();
        if(!planned)return respond({ok:false,error:'Weekly menu not found'},404);
        if(planned.status==='archived')return respond({ok:false,error:'Cannot create physical inventory for archived menu'},409);
        const existing=await env.OBA_DB.prepare('SELECT inventory_drop_id AS inventoryDropId FROM commerce_weekly_inventory_links WHERE planning_drop_id=?').bind(planningId).first();
        if(existing)return respond({ok:false,error:'This weekly menu already has an inventory drop linked',inventoryDropId:existing.inventoryDropId},409);
        // Check the actual deployed inventory schema before inserting; fail closed on unexpected required fields.
        const result=await env.OBA_DB.prepare('PRAGMA table_info(inventory_drops)').all();
        const columns=result.results||[];
        const byName=new Map(columns.map(c=>[c.name,c]));
        const required=['drop_id','name','status'];
        if(required.some(c=>!byName.has(c)))return respond({ok:false,error:'Inventory schema incompatible with draft creation'},503);
        const values={drop_id:'wd-inv-'+crypto.randomUUID(),name:String(planned.title).slice(0,120),status:'draft',sales_start_at:planned.sales_start_at||null,sales_end_at:planned.sales_end_at||null,fulfillment_start_date:planned.pickup_start_date||null,fulfillment_end_date:planned.pickup_end_date||null};
        const insertColumns=Object.keys(values).filter(c=>byName.has(c));
        const unhandled=columns.filter(c=>Number(c.notnull)===1&&c.dflt_value==null&&Number(c.pk)!==1&&!insertColumns.includes(c.name));
        if(unhandled.length)return respond({ok:false,error:'Inventory schema requires additional fields; no drop created'},503);
        const inventoryId=values.drop_id;
        // Cloudflare D1 batch writes are transactional: the new drop cannot be left orphaned if linking fails.
        const results=await env.OBA_DB.batch([
          env.OBA_DB.prepare(`INSERT INTO inventory_drops (${insertColumns.join(',')}) VALUES (${insertColumns.map(()=>'?').join(',')})`).bind(...insertColumns.map(c=>values[c])),
          env.OBA_DB.prepare('INSERT INTO commerce_weekly_inventory_links (planning_drop_id,inventory_drop_id,created_by_crew_id) VALUES (?,?,?)').bind(planningId,inventoryId,String(session.crewUserId))
        ]);
        if(results.some(r=>!r.success))throw Error('Draft creation did not complete');
        try{await recordCrewSecurityEvent(env,{eventType:'crew_weekly_draft_inventory_created',crewUserId:Number(session.crewUserId),details:{planningDropId:planningId,inventoryDropId:inventoryId}})}catch(e){console.error('Draft inventory audit failed',e)}
        return respond({ok:true,planningDropId:planningId,inventoryDropId:inventoryId,status:'draft',stockCreated:false,checkoutChanged:false},201);
      }catch(error){console.error('Draft inventory creation failed',error);return respond({ok:false,error:'Unable to create draft inventory drop. No stock was changed.'},409)}
    }

    // PHASE 02B: Link a planning menu to an EXISTING physical inventory drop.
    // No stock/checkout writes. Never infer stock from the planning menu.
    if (url.pathname === '/crew/weekly-drops/inventory' || url.pathname === '/crew/weekly-drops/inventory/link') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const respond=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
      const read=url.pathname==='/crew/weekly-drops/inventory';
      if(request.method!==(read?'GET':'POST'))return respond({ok:false,error:'Method Not Allowed'},405);
      if(!read&&!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return respond({ok:false,error:'Origin not allowed'},403);
      const session=await getCrewSession(request,env);
      if(!session)return respond({ok:false,error:'Crew authentication required'},401);
      const denied=await requireCrewAccessPermission(env,session,read?'inventory.view':'inventory.manage',corsHeaders);
      if(denied)return denied;
      if(!read){const deniedProducts=await requireCrewAccessPermission(env,session,'products.manage',corsHeaders);if(deniedProducts)return deniedProducts;}
      try{
        if(!read){
          const size=Number(request.headers.get('Content-Length')||0);
          if(size>2000)return respond({ok:false,error:'Request too large'},413);
          const raw=await request.text();if(raw.length>2000)return respond({ok:false,error:'Request too large'},413);
          let body;try{body=JSON.parse(raw)}catch{return respond({ok:false,error:'Invalid JSON'},400)}
          const planningId=String(body?.planningDropId||'');
          const inventoryId=body?.inventoryDropId===null?'':String(body?.inventoryDropId||'');
          if(!/^wd-[a-f0-9-]{36}$/.test(planningId)||inventoryId.length>150|| (inventoryId && !/^[a-zA-Z0-9_-]+$/.test(inventoryId)))return respond({ok:false,error:'Invalid drop identifier'},400);
          const planned=await env.OBA_DB.prepare('SELECT status FROM commerce_weekly_drops WHERE drop_id=?').bind(planningId).first();
          if(!planned)return respond({ok:false,error:'Weekly menu not found'},404);
          if(planned.status==='archived')return respond({ok:false,error:'Cannot link an archived weekly menu'},409);
          if(inventoryId){
            const inventory=await env.OBA_DB.prepare('SELECT drop_id FROM inventory_drops WHERE drop_id=?').bind(inventoryId).first();
            if(!inventory)return respond({ok:false,error:'Inventory drop not found'},404);
            const other=await env.OBA_DB.prepare('SELECT planning_drop_id FROM commerce_weekly_inventory_links WHERE inventory_drop_id=? AND planning_drop_id<>?').bind(inventoryId,planningId).first();
            if(other)return respond({ok:false,error:'That inventory drop is already linked to another weekly menu'},409);
            await env.OBA_DB.prepare(`INSERT INTO commerce_weekly_inventory_links(planning_drop_id,inventory_drop_id,created_by_crew_id) VALUES(?,?,?) ON CONFLICT(planning_drop_id) DO UPDATE SET inventory_drop_id=excluded.inventory_drop_id,updated_at=CURRENT_TIMESTAMP`).bind(planningId,inventoryId,String(session.crewUserId)).run();
          }else await env.OBA_DB.prepare('DELETE FROM commerce_weekly_inventory_links WHERE planning_drop_id=?').bind(planningId).run();
          try{await recordCrewSecurityEvent(env,{eventType:'crew_weekly_inventory_link_updated',crewUserId:Number(session.crewUserId),details:{planningDropId:planningId,inventoryDropId:inventoryId||null}})}catch(e){console.error('Inventory link audit failed',e)}
          return respond({ok:true,planningDropId:planningId,inventoryDropId:inventoryId||null,stockChanged:false,checkoutChanged:false});
        }
        const planningId=url.searchParams.get('planningDropId')||'';
        if(!/^wd-[a-f0-9-]{36}$/.test(planningId))return respond({ok:false,error:'Valid saved weekly menu required'},400);
        const planned=await env.OBA_DB.prepare('SELECT drop_id,status FROM commerce_weekly_drops WHERE drop_id=?').bind(planningId).first();
        if(!planned)return respond({ok:false,error:'Weekly menu not found'},404);
        const [inventoryDrops,links,selectionRows,locations]=await Promise.all([
          env.OBA_DB.prepare(`SELECT drop_id AS dropId,name,status,sales_start_at AS salesStartAt,sales_end_at AS salesEndAt FROM inventory_drops ORDER BY created_at DESC LIMIT 50`).all(),
          env.OBA_DB.prepare('SELECT inventory_drop_id AS inventoryDropId FROM commerce_weekly_inventory_links WHERE planning_drop_id=?').bind(planningId).first(),
          env.OBA_DB.prepare(`SELECT p.product_id AS productId,c.name AS name,p.online_enabled AS onlineEnabled,p.bertha_enabled AS berthaEnabled,p.events_enabled AS eventsEnabled FROM commerce_weekly_drop_products p JOIN commerce_products c ON c.product_id=p.product_id WHERE p.drop_id=? ORDER BY p.sort_order`).bind(planningId).all(),
          env.OBA_DB.prepare(`SELECT location_id AS locationId,name,location_type AS locationType,status FROM inventory_locations WHERE status='active' ORDER BY name`).all()
        ]);
        const linkedId=links?.inventoryDropId||null;
        if(!linkedId)return respond({ok:true,planningDropId:planningId,inventoryDropId:null,inventoryDrops:inventoryDrops.results||[],locations:locations.results||[],products:(selectionRows.results||[]).map(p=>({...p,physicalTotal:0,sold:0,reserved:0,allocations:[],inventoryPresent:false})),stockConnected:false,checkoutConnected:false});
        const [itemRows,allocationRows,reservationRows]=await Promise.all([
          env.OBA_DB.prepare(`SELECT inventory_item_id AS inventoryItemId,product_id AS productId,quantity_total AS quantityTotal,quantity_sold AS quantitySold,status FROM inventory_items WHERE drop_id=?`).bind(linkedId).all(),
          env.OBA_DB.prepare(`SELECT i.product_id AS productId,a.location_id AS locationId,a.quantity_allocated AS quantityAllocated,a.status FROM inventory_allocations a JOIN inventory_items i ON i.inventory_item_id=a.inventory_item_id WHERE i.drop_id=?`).bind(linkedId).all(),
          env.OBA_DB.prepare(`SELECT i.product_id AS productId,SUM(ri.quantity) AS reserved FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now') GROUP BY i.product_id`).bind(linkedId).all()
        ]);
        const data=(selectionRows.results||[]).map(p=>{
          const items=(itemRows.results||[]).filter(i=>i.productId===p.productId);
          const alloc=(allocationRows.results||[]).filter(a=>a.productId===p.productId&&a.status==='active').map(a=>({locationId:a.locationId,quantity:Number(a.quantityAllocated||0)}));
          const holds=(reservationRows.results||[]).find(r=>r.productId===p.productId);
          return {...p,inventoryItemId:items[0]?.inventoryItemId||null,inventoryPresent:items.length>0,physicalTotal:items.reduce((n,i)=>n+Number(i.quantityTotal||0),0),sold:items.reduce((n,i)=>n+Number(i.quantitySold||0),0),reserved:Number(holds?.reserved||0),allocations:alloc};
        });
        return respond({ok:true,planningDropId:planningId,inventoryDropId:linkedId,inventoryDrops:inventoryDrops.results||[],locations:locations.results||[],products:data,stockConnected:true,checkoutConnected:false});
      }catch(error){console.error('Weekly inventory bridge failed',error);return respond({ok:false,error:'Inventory snapshot unavailable. Confirm Phase 02B migration and existing inventory schema.'},503)}
    }

    // PHASE 03D.4T: Owner-only isolated Square Sandbox payment and inventory settlement.
    // Unlike the public /checkout, every D1 operation here uses OBA_ACCEPTANCE_DB.
    if (url.pathname === '/crew/giraffe-packs/acceptance-payment') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const send=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return send({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com'].includes(request.headers.get('Origin')))
        return send({ok:false,error:'Forbidden origin'},403);
      const session=await getCrewSession(request,env);
      if(!session)return send({ok:false,error:'Crew authentication required'},401);
      if(String(session.role||'').toLowerCase()!=='owner')return send({ok:false,error:'Owner access required'},403);
      if(env.ENABLE_OWNER_PACK_ACCEPTANCE!=='true'||env.ENABLE_OWNER_PACK_PAYMENT_ACCEPTANCE!=='true'
         ||env.ENABLE_GIRAFFE_PACK_CHECKOUT==='true'||String(env.SQUARE_ENVIRONMENT||'sandbox').toLowerCase()!=='sandbox')
        return send({ok:false,error:'Dedicated acceptance payment switch, Sandbox, and disabled public pack checkout required'},409);
      const db=env.OBA_ACCEPTANCE_DB;
      if(!db||!env.OBA_DB||!env.SQUARE_ACCESS_TOKEN||!env.SQUARE_LOCATION_ID)
        return send({ok:false,error:'Isolated DB or Square Sandbox configuration missing'},503);
      let body;try{const raw=await request.text();if(raw.length>512)return send({ok:false,error:'Body too large'},413);body=JSON.parse(raw);}catch{return send({ok:false,error:'Invalid JSON'},400);}
      if(body?.confirm!=='CHARGE ISOLATED SQUARE SANDBOX' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(body?.reservationId||''))
        return send({ok:false,error:'Explicit confirmation and valid test reservation required'},400);
      const reservationId=body.reservationId,dropId='stage-00c-test',attemptId=reservationId;
      const prefix='oba-acceptance-'+reservationId.slice(0,18);
      // Repeat binding marker checks before any test write or external charge.
      try{
        const [marker,bad,primary]=await Promise.all([
          db.prepare('SELECT drop_id FROM inventory_drops WHERE drop_id=?').bind(dropId).first(),
          db.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=?').bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first(),
          env.OBA_DB.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=?').bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first()
        ]);
        if(!marker||bad||!primary)return send({ok:false,error:'D1 isolation check failed'},409);
      }catch(e){console.error('4T isolation probe',e);return send({ok:false,error:'Isolation check unavailable'},503);}
      const lookup=()=>db.prepare(`SELECT r.reservation_id,r.cart_id,r.status,r.expires_at,r.checkout_attempt_id,r.square_order_id,
        a.payment_status,a.checkout_status,a.square_payment_id,a.total_cents,a.request_fingerprint
        FROM cart_reservations r LEFT JOIN checkout_attempts a ON a.checkout_attempt_id=r.checkout_attempt_id
        WHERE r.reservation_id=? AND r.drop_id=? AND r.cart_id LIKE 'oba-acceptance-%' LIMIT 1`)
        .bind(reservationId,dropId).first();
      let reservation=await lookup();
      if(!reservation)return send({ok:false,error:'Isolated hold not found'},404);
      if(reservation.status==='converted'&&reservation.checkout_status==='completed'&&
        reservation.payment_status==='COMPLETED'&&reservation.square_payment_id)
        return send({ok:true,alreadyCompleted:true,acceptanceOnly:true,paymentId:reservation.square_payment_id,amountCents:1100});
      if(reservation.status!=='active')return send({ok:false,error:'Reservation is not active; cannot charge'},409);
      // Fail closed for ALL existing, incomplete attempts. A payment can exist at Square
      // even if this D1 row has no payment ID (network failure after Square charged).
      // Only independent Square reconciliation can authorize recovery of that attempt.
      const priorAttempt=await db.prepare('SELECT * FROM checkout_attempts WHERE checkout_attempt_id=?').bind(attemptId).first();
      if(priorAttempt)return send({ok:false,manualReviewRequired:true,acceptanceOnly:true,
        error:'This reservation already has a checkout attempt. Inspect its Square order/payment and acceptance status; no additional payment was attempted.',
        reservationId,checkoutAttemptId:attemptId,checkoutStatus:priorAttempt.checkout_status,
        paymentStatus:priorAttempt.payment_status,squareOrderId:priorAttempt.square_order_id||null,
        squarePaymentId:priorAttempt.square_payment_id||null},409);
      if(!Number.isFinite(Date.parse(reservation.expires_at))||Date.parse(reservation.expires_at)<=Date.now()+90000)
        return send({ok:false,error:'Acceptance reservation has expired or is too near expiry to start a payment. No payment attempted.'},409);
      const items=(await db.prepare(`SELECT i.product_id AS productId,i.inventory_item_id AS itemId,ri.quantity AS qty,
        i.quantity_total AS physicalTotal,i.quantity_sold AS physicalSold,
        c.classification AS classification,
        COALESCE((SELECT SUM(a.quantity_allocated) FROM inventory_allocations a
          JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE a.inventory_item_id=i.inventory_item_id AND a.status='active' AND l.status='active' AND l.location_type='online'),0) AS online
        FROM cart_reservation_items ri JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id
        JOIN commerce_products c ON c.product_id=i.product_id
        WHERE ri.reservation_id=? AND i.drop_id=? ORDER BY i.product_id`).bind(reservationId,dropId).all()).results||[];
      const expected=['biscoff-lava-crunch','brown-butter-bliss','campfire-crunch'];
      if(items.length!==3||items.some((i,n)=>i.productId!==expected[n]||Number(i.qty)!==1||
        !['regular','specialty'].includes(i.classification))||
        items.reduce((sum,i)=>sum+Number(i.qty),0)!==3)
        return send({ok:false,error:'Reservation composition mismatch; no payment attempted'},409);
      const quote=1000+100*items.filter(i=>i.classification==='specialty').length;
      if(quote!==1100)return send({ok:false,error:'Expected $11 Sandbox quote not matched'},409);
      if(items.some(i=>Number(i.online)<1||Number(i.physicalTotal)-Number(i.physicalSold)<1))
        return send({ok:false,error:'Not enough isolated Online inventory for conversion'},409);
      const attemptFingerprint='owner-acceptance-lil-v1-'+reservationId;
      try{
        await db.prepare(`INSERT OR IGNORE INTO checkout_attempts
          (checkout_attempt_id,fulfillment_type,payment_status,checkout_status,subtotal_cents,total_cents,request_fingerprint)
          VALUES (?,'pickup','pending','awaiting_order',1100,1100,?)`).bind(attemptId,attemptFingerprint).run();
        await db.prepare(`UPDATE cart_reservations SET checkout_attempt_id=?,updated_at=CURRENT_TIMESTAMP
          WHERE reservation_id=? AND status='active' AND (checkout_attempt_id IS NULL OR checkout_attempt_id=?)`)
          .bind(attemptId,reservationId,attemptId).run();
        const [attempt,linked]=await Promise.all([
          db.prepare('SELECT * FROM checkout_attempts WHERE checkout_attempt_id=?').bind(attemptId).first(),lookup()
        ]);
        if(!attempt||attempt.request_fingerprint!==attemptFingerprint||linked?.checkout_attempt_id!==attemptId)
          return send({ok:false,error:'Checkout attempt binding failed; no charge made'},409);
        // D1 compare-and-swap: only ONE concurrent request may transition this
        // reservation from awaiting_order to payment_processing. Never steal a claim.
        // The expiry guard is inside the atomic UPDATE, not just a prior SELECT.
        const claim=await db.prepare(`UPDATE checkout_attempts SET checkout_status='payment_processing',
          updated_at=CURRENT_TIMESTAMP WHERE checkout_attempt_id=?
          AND request_fingerprint=? AND checkout_status='awaiting_order'
          AND square_order_id IS NULL AND square_payment_id IS NULL
          AND EXISTS (SELECT 1 FROM cart_reservations r
            WHERE r.reservation_id=? AND r.drop_id=? AND r.checkout_attempt_id=checkout_attempts.checkout_attempt_id
              AND r.status='active' AND r.square_order_id IS NULL
              AND julianday(r.expires_at)>julianday('now','+90 seconds'))`)
          .bind(attemptId,attemptFingerprint,reservationId,dropId).run();
        if(Number(claim.meta?.changes||0)!==1)
          return send({ok:false,manualReviewRequired:true,acceptanceOnly:true,
            error:'Checkout attempt already claimed, expired, or changed. No additional Square payment was attempted.',
            reservationId,checkoutAttemptId:attemptId},409);
      }catch(e){console.error('4T checkout attempt setup',e);return send({ok:false,error:'Could not claim isolated checkout attempt; inspect its status before retrying'},503);}
      const square=async(path,payload)=>{
        const response=await fetch('https://connect.squareupsandbox.com/v2/'+path,{
          method:'POST',headers:{'Square-Version':'2026-01-22','Authorization':'Bearer '+env.SQUARE_ACCESS_TOKEN,
            'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if(!response.ok){
          // Log only structured Square error codes, never credentials or payment tokens.
          console.error('4T Square Sandbox API rejection',JSON.stringify({
            endpoint:path,httpStatus:response.status,
            errors:(Array.isArray(result.errors)?result.errors:[]).map(e=>({category:e.category,code:e.code}))
          }));
          throw new Error('Square '+path+' rejected request (HTTP '+response.status+')');
        }
        return result;
      };
      let squareOrderId=null,squarePaymentId=null;
      try{
        let attempt=await db.prepare('SELECT * FROM checkout_attempts WHERE checkout_attempt_id=?').bind(attemptId).first();
        if(attempt?.checkout_status!=='payment_processing'||attempt?.square_payment_id||attempt?.square_order_id)
          throw new Error('Acceptance payment claim no longer exclusively owned; no new Square request');
        squareOrderId=null;
        if(!squareOrderId){
          const order=await square('orders',{idempotency_key:'oba-acceptance-order-'+reservationId,
            order:{location_id:env.SQUARE_LOCATION_ID,reference_id:prefix,
              line_items:[{name:'Lil Giraffe - Sandbox acceptance only',quantity:'1',
                base_price_money:{amount:1100,currency:'USD'}}]}});
          squareOrderId=order.order?.id;
          if(!squareOrderId||Number(order.order?.total_money?.amount)!==1100)
            throw new Error('Square order total did not match $11');
          await db.batch([
            db.prepare(`UPDATE checkout_attempts SET square_order_id=?,checkout_status='order_created',updated_at=CURRENT_TIMESTAMP
              WHERE checkout_attempt_id=? AND (square_order_id IS NULL OR square_order_id=?)`)
              .bind(squareOrderId,attemptId,squareOrderId),
            db.prepare(`UPDATE cart_reservations SET square_order_id=?,updated_at=CURRENT_TIMESTAMP
              WHERE reservation_id=? AND status='active' AND (square_order_id IS NULL OR square_order_id=?)`)
              .bind(squareOrderId,reservationId,squareOrderId)
          ]);
        }
        attempt=await db.prepare('SELECT * FROM checkout_attempts WHERE checkout_attempt_id=?').bind(attemptId).first();
        reservation=await lookup();
        if(attempt?.square_order_id!==squareOrderId||reservation?.square_order_id!==squareOrderId)
          throw new Error('Square order linkage was not persisted');
        squarePaymentId=attempt.square_payment_id||null;
        if(!squarePaymentId){
          // Square's documented Sandbox-only source. No card data or customer input.
          const paid=await square('payments',{source_id:'cnon:card-nonce-ok',
            idempotency_key:'oba-pay-'+reservationId,amount_money:{amount:1100,currency:'USD'},
            order_id:squareOrderId,location_id:env.SQUARE_LOCATION_ID,reference_id:prefix,autocomplete:true});
          const p=paid.payment;
          if(!p?.id||p.status!=='COMPLETED'||p.order_id!==squareOrderId||Number(p.amount_money?.amount)!==1100)
            throw new Error('Square payment not verified as COMPLETED for $11');
          squarePaymentId=p.id;
          await db.prepare(`UPDATE checkout_attempts SET square_payment_id=?,payment_status='COMPLETED',
            checkout_status='payment_completed_inventory_pending',updated_at=CURRENT_TIMESTAMP
            WHERE checkout_attempt_id=? AND square_order_id=? AND (square_payment_id IS NULL OR square_payment_id=?)`)
            .bind(squarePaymentId,attemptId,squareOrderId,squarePaymentId).run();
        }
        // Verify payment against Square before touching inventory, including on retry.
        const verifiedResponse=await fetch('https://connect.squareupsandbox.com/v2/payments/'+encodeURIComponent(squarePaymentId),{
          headers:{'Square-Version':'2026-01-22','Authorization':'Bearer '+env.SQUARE_ACCESS_TOKEN}});
        const verified=await verifiedResponse.json();
        if(!verifiedResponse.ok||verified.payment?.status!=='COMPLETED'||
          verified.payment?.order_id!==squareOrderId||Number(verified.payment?.amount_money?.amount)!==1100||
          verified.payment?.reference_id!==prefix)
          throw new Error('Square paid-state verification failed; no inventory updated');
        const state=await lookup();
        if(state.status==='converted'){
          await db.prepare(`UPDATE checkout_attempts SET checkout_status='completed',payment_status='COMPLETED',
            square_payment_id=?,updated_at=CURRENT_TIMESTAMP WHERE checkout_attempt_id=?`)
            .bind(squarePaymentId,attemptId).run();
          return send({ok:true,alreadyCompleted:true,acceptanceOnly:true,paymentId:squarePaymentId,amountCents:1100});
        }
        if(state.status!=='active'||state.square_order_id!==squareOrderId)
          throw new Error('Paid reservation no longer active: manual reconciliation required');
        // A single transactional D1 batch converts all three flavors or none; existing triggers protect stock.
        const online=await db.prepare(`SELECT location_id FROM inventory_locations
          WHERE location_type='online' AND status='active' ORDER BY location_id`).all();
        if((online.results||[]).length!==1)throw new Error('Online location not uniquely configured');
        const onlineId=online.results[0].location_id;
        const updates=[];
        for(const item of items){
          updates.push(db.prepare(`UPDATE inventory_allocations SET quantity_allocated=quantity_allocated-1,updated_at=CURRENT_TIMESTAMP
            WHERE inventory_item_id=? AND location_id=? AND status='active' AND quantity_allocated>=1
            AND EXISTS(SELECT 1 FROM cart_reservations WHERE reservation_id=? AND status='active' AND square_order_id=?)`)
            .bind(item.itemId,onlineId,reservationId,squareOrderId));
          updates.push(db.prepare(`INSERT INTO inventory_movements
            (inventory_item_id,movement_type,from_location_id,quantity,reason,reference_type,reference_id,created_by)
            VALUES(CASE WHEN changes()=1 THEN ? ELSE NULL END,'sale',?,1,
            'Owner-only Square Sandbox acceptance','square_order',?,'checkout')`)
            .bind(item.itemId,onlineId,squareOrderId));
          updates.push(db.prepare(`UPDATE inventory_items SET quantity_sold=quantity_sold+1,updated_at=CURRENT_TIMESTAMP
            WHERE inventory_item_id=? AND drop_id=?`).bind(item.itemId,dropId));
        }
        updates.push(db.prepare(`UPDATE cart_reservations SET status='converted',updated_at=CURRENT_TIMESTAMP
          WHERE reservation_id=? AND square_order_id=? AND checkout_attempt_id=? AND status='active'`)
          .bind(reservationId,squareOrderId,attemptId));
        updates.push(db.prepare(`UPDATE checkout_attempts SET payment_status='COMPLETED',checkout_status='completed',
          square_payment_id=?,updated_at=CURRENT_TIMESTAMP WHERE checkout_attempt_id=? AND square_order_id=?`)
          .bind(squarePaymentId,attemptId,squareOrderId));
        await db.batch(updates);
        const settled=await lookup();
        if(settled?.status!=='converted'||settled?.checkout_status!=='completed')
          throw new Error('Inventory conversion unverified after batch');
        return send({ok:true,acceptanceOnly:true,sandbox:true,paymentStatus:'COMPLETED',
          inventoryConverted:true,reservationId,squareOrderId,squarePaymentId,amountCents:1100});
      }catch(e){
        console.error('4T acceptance payment/reconciliation exception',e);
        // CRITICAL: charge may have succeeded even if the network or D1 update failed.
        // Never ask for another hold or a new payment idempotency key for this case.
        if(squarePaymentId){
          await db.prepare(`UPDATE checkout_attempts SET checkout_status='inventory_reconciliation_failed',
            square_payment_id=COALESCE(square_payment_id,?),updated_at=CURRENT_TIMESTAMP
            WHERE checkout_attempt_id=? AND checkout_status!='completed'`)
            .bind(squarePaymentId,attemptId).run().catch(()=>{});
        }else{
          // A missing local Square payment ID does NOT prove the Sandbox charge failed.
          // Keep the attempted payment locked and require external verification.
          await db.prepare(`UPDATE checkout_attempts SET checkout_status='payment_state_uncertain',
            updated_at=CURRENT_TIMESTAMP WHERE checkout_attempt_id=?
            AND checkout_status IN ('payment_processing','order_created')`)
            .bind(attemptId).run().catch(()=>{});
        }
        return send({ok:false,manualReviewRequired:true,
          error:'Square Sandbox order/payment state is uncertain or settlement failed. Do NOT create another hold or payment; inspect acceptance checkout attempt and Square.',
          reservationId,squareOrderId,squarePaymentId},503);
      }
    }

    // PHASE 03D.5A: Read-only isolated acceptance transaction inspector.
    // Never contacts Square, changes reservation state, or writes inventory.
    if (url.pathname === '/crew/giraffe-packs/acceptance-status') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const send=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='GET')return send({ok:false,error:'Method Not Allowed'},405);
      const session=await getCrewSession(request,env);
      if(!session)return send({ok:false,error:'Crew authentication required'},401);
      if(String(session.role||'').toLowerCase()!=='owner')return send({ok:false,error:'Owner access required'},403);
      if(!env.OBA_ACCEPTANCE_DB||!env.OBA_DB)return send({ok:false,error:'D1 bindings unavailable'},503);
      const reservationId=url.searchParams.get('reservationId')||'';
      if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(reservationId))
        return send({ok:false,error:'Valid acceptance reservation ID required'},400);
      const db=env.OBA_ACCEPTANCE_DB,dropId='stage-00c-test';
      try{
        const [marker,unexpected,primary]=await Promise.all([
          db.prepare('SELECT drop_id FROM inventory_drops WHERE drop_id=?').bind(dropId).first(),
          db.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=?')
            .bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first(),
          env.OBA_DB.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=?')
            .bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first()
        ]);
        if(!marker||unexpected||!primary)return send({ok:false,error:'D1 isolation verification failed'},409);
        const reservation=await db.prepare(`SELECT r.reservation_id AS reservationId,r.status AS reservationStatus,
          r.expires_at AS expiresAt,r.square_order_id AS reservationOrderId,
          r.checkout_attempt_id AS checkoutAttemptId,
          a.square_order_id AS attemptOrderId,a.square_payment_id AS squarePaymentId,
          a.payment_status AS paymentStatus,a.checkout_status AS checkoutStatus,
          a.total_cents AS totalCents
          FROM cart_reservations r LEFT JOIN checkout_attempts a ON a.checkout_attempt_id=r.checkout_attempt_id
          WHERE r.reservation_id=? AND r.drop_id=? AND r.cart_id LIKE 'oba-acceptance-%' LIMIT 1`)
          .bind(reservationId,dropId).first();
        if(!reservation)return send({ok:false,error:'Isolated acceptance reservation not found'},404);
        const [items,movements]=await Promise.all([
          db.prepare(`SELECT i.product_id AS productId,i.product_name AS productName,
            ri.quantity AS reservedQuantity,i.quantity_sold AS physicalSold
            FROM cart_reservation_items ri JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id
            WHERE ri.reservation_id=? AND i.drop_id=? ORDER BY i.product_id`).bind(reservationId,dropId).all(),
          db.prepare(`SELECT i.product_id AS productId,COUNT(*) AS movementCount,
            COALESCE(SUM(m.quantity),0) AS soldQuantity
            FROM inventory_movements m JOIN inventory_items i ON i.inventory_item_id=m.inventory_item_id
            WHERE i.drop_id=? AND m.reference_type='square_order'
              AND m.reference_id=? AND m.movement_type='sale'
            GROUP BY i.product_id`).bind(dropId,reservation.reservationOrderId||'').all()
        ]);
        const byProduct=new Map((movements.results||[]).map(x=>[x.productId,x]));
        const flavors=(items.results||[]).map(i=>({
          productId:i.productId,productName:i.productName,reservedQuantity:Number(i.reservedQuantity),
          physicalSold:Number(i.physicalSold),
          saleMovements:Number(byProduct.get(i.productId)?.movementCount||0),
          saleMovementQuantity:Number(byProduct.get(i.productId)?.soldQuantity||0)
        }));
        const orderConsistent=!!reservation.reservationOrderId&&
          reservation.reservationOrderId===reservation.attemptOrderId;
        const soldLedgerMatches=flavors.length===3&&flavors.every(f=>
          f.reservedQuantity===1&&f.saleMovements===1&&f.saleMovementQuantity===1);
        const converted=reservation.reservationStatus==='converted'&&
          reservation.checkoutStatus==='completed'&&reservation.paymentStatus==='COMPLETED';
        return send({ok:true,readOnly:true,acceptanceOnly:true,...reservation,
          flavors,checks:{orderConsistent,soldLedgerMatches,converted},
          needsManualReview:!converted||!orderConsistent||!soldLedgerMatches,
          note:'Database audit only; this endpoint does not independently verify Square payment state.'});
      }catch(error){console.error('03D.5A acceptance inspection failed',error);
        return send({ok:false,error:'Acceptance status inspection unavailable'},503);}
    }

    // PHASE 03D.4R: Owner-only atomic test reservation against ACCEPTANCE D1 ONLY.
    // Deliberately no Square charge, Square webhook, production DB write, or public flag change.
    if (url.pathname === '/crew/giraffe-packs/acceptance-test') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const send=(value,status=200)=>Response.json(value,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='GET' && request.method!=='POST' && request.method!=='DELETE' && request.method!=='PATCH')
        return send({ok:false,error:'Method Not Allowed'},405);
      const session=await getCrewSession(request,env); // authenticate against real Crew DB
      if(!session)return send({ok:false,error:'Crew authentication required'},401);
      if(String(session.role||'').toLowerCase()!=='owner')
        return send({ok:false,error:'Owner access required'},403);
      const testDb=env.OBA_ACCEPTANCE_DB;
      if(!testDb||typeof testDb.prepare!=='function')
        return send({ok:false,error:'OBA_ACCEPTANCE_DB binding is missing'},503);
      if(String(env.SQUARE_ENVIRONMENT||'sandbox').toLowerCase()!=='sandbox'||
         env.ENABLE_GIRAFFE_PACK_CHECKOUT==='true')
        return send({ok:false,error:'Sandbox mode and disabled public pack checkout required'},409);
      const dropId='stage-00c-test';
      const wanted=['brown-butter-bliss','campfire-crunch','biscoff-lava-crunch'];
      const origin=request.headers.get('Origin');
      if(request.method!=='GET' && !['https://ollysbakedassortments.com',
        'https://www.ollysbakedassortments.com'].includes(origin))
        return send({ok:false,error:'Origin not allowed'},403);
      // A marker on both D1 connections is checked BEFORE any acceptance writes.
      try {
        const [marker,unexpected,primary]=await Promise.all([
          testDb.prepare('SELECT drop_id FROM inventory_drops WHERE drop_id=? LIMIT 1').bind(dropId).first(),
          testDb.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1')
            .bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first(),
          env.OBA_DB.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1')
            .bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first()
        ]);
        if(!marker||unexpected||!primary)return send({ok:false,error:'D1 isolation marker verification failed; no writes allowed'},409);
      }catch(error){console.warn('4R isolation check failed',error);
        return send({ok:false,error:'D1 isolation probe unavailable'},503);}
      const readSnapshot=async()=>{
        const [items,products,holds]=await Promise.all([
          testDb.prepare(`SELECT i.product_id AS productId,i.inventory_item_id AS itemId,
              i.quantity_total AS total,i.quantity_sold AS sold,
              COALESCE(SUM(CASE WHEN a.status='active' AND l.status='active'
                AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS online
              FROM inventory_items i
              LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id
              LEFT JOIN inventory_locations l ON l.location_id=a.location_id
              WHERE i.drop_id=? AND i.status='active'
              GROUP BY i.inventory_item_id,i.product_id,i.quantity_total,i.quantity_sold`)
            .bind(dropId).all(),
          testDb.prepare(`SELECT product_id AS productId,classification,published,
              unit_price_approved AS approved FROM commerce_products
              WHERE product_id IN ('brown-butter-bliss','campfire-crunch','biscoff-lava-crunch')`).all(),
          testDb.prepare(`SELECT ri.inventory_item_id AS itemId,SUM(ri.quantity) AS held
            FROM cart_reservation_items ri JOIN cart_reservations r
              ON r.reservation_id=ri.reservation_id
            WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
            GROUP BY ri.inventory_item_id`).bind(dropId).all()
        ]);
        const byProduct=new Map(),byClass=new Map(),held=new Map();
        for(const row of items.results||[]){
          const array=byProduct.get(row.productId)||[];array.push(row);byProduct.set(row.productId,array);
        }
        for(const row of products.results||[])byClass.set(row.productId,row);
        for(const row of holds.results||[])held.set(Number(row.itemId),Number(row.held)||0);
        let count=0,valid=true,specialty=0;
        const flavors=wanted.map(productId=>{
          const rows=byProduct.get(productId)||[];
          const item=rows.length===1?rows[0]:null;
          const product=byClass.get(productId);
          const available=item?Math.max(0,Number(item.online||0)-(held.get(Number(item.itemId))||0)):0;
          const classification=product?.classification||null;
          if(classification==='specialty')specialty++;
          if(rows.length!==1 || !['regular','specialty'].includes(classification)||available<1)valid=false;
          count+=Number(available);
          return {productId,classification,inventoryItemId:item?.itemId||null,
            onlineRemaining:Number(item?.online||0),activeHolds:item?(held.get(Number(item.itemId))||0):0,
            available,configured:rows.length===1};
        });
        return {flavors,ready:valid,priceCents:1000+100*specialty,
          plannedQuantity:3,dropId,checkoutAuthorized:false,priceApprovalNotVerified:true};
      };
      if(request.method==='GET'){
        try {return send({ok:true,readOnly:true,...await readSnapshot()});}
        catch(error){console.warn('4R acceptance snapshot failure',error);
          return send({ok:false,error:'Acceptance inventory snapshot unavailable'},503);}
      }
      const bodyText=await request.text();
      if(bodyText.length>2000)return send({ok:false,error:'Request too large'},413);
      let body;try{body=JSON.parse(bodyText);}catch{return send({ok:false,error:'Invalid JSON'},400);}
      // PHASE 03D.4S: Explicitly seeded, synthetic stock in ACCEPTANCE D1 only.
      // This does not approve prices, enable checkout, or affect production inventory.
      if(request.method==='PATCH'){
        if(env.ENABLE_OWNER_PACK_ACCEPTANCE!=='true')
          return send({ok:false,error:'Enable the separate Owner acceptance test toggle first'},409);
        if(body.confirm!=='PREPARE SYNTHETIC ACCEPTANCE STOCK')
          return send({ok:false,error:'Explicit synthetic-stock confirmation required'},400);
        try{
          const known={
            'brown-butter-bliss':{name:'Brown Butter Bliss',classification:'regular'},
            'campfire-crunch':{name:'Campfire Crunch',classification:'specialty'},
            'biscoff-lava-crunch':{name:'Biscoff Lava Crunch',classification:'regular'}
          };
          const [catalog,existing,locations,heldRows]=await Promise.all([
            testDb.prepare(`SELECT product_id AS productId,classification FROM commerce_products
              WHERE product_id IN ('brown-butter-bliss','campfire-crunch','biscoff-lava-crunch')`).all(),
            testDb.prepare(`SELECT i.product_id AS productId,i.inventory_item_id AS itemId,
              i.quantity_total AS total,i.quantity_sold AS sold,i.status,
              COALESCE(SUM(a.quantity_allocated),0) AS allocations
              FROM inventory_items i LEFT JOIN inventory_allocations a
              ON a.inventory_item_id=i.inventory_item_id AND a.status='active'
              WHERE i.drop_id=? AND i.product_id IN ('brown-butter-bliss','campfire-crunch','biscoff-lava-crunch')
              GROUP BY i.inventory_item_id`).bind(dropId).all(),
            testDb.prepare(`SELECT location_id AS id FROM inventory_locations
              WHERE location_type='online' AND status='active' ORDER BY location_id`).all(),
            testDb.prepare(`SELECT i.product_id AS productId,COUNT(*) AS holds
              FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id
              JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id
              WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
              GROUP BY i.product_id`).bind(dropId).all()
          ]);
          if((locations.results||[]).length!==1)
            return send({ok:false,error:'Exactly one active Online inventory location required'},409);
          const onlineId=locations.results[0].id;
          const catalogMap=new Map((catalog.results||[]).map(x=>[x.productId,x]));
          const existingMap=new Map(),activeHolds=new Set((heldRows.results||[]).map(x=>x.productId));
          for(const item of existing.results||[]){
            const rows=existingMap.get(item.productId)||[];rows.push(item);existingMap.set(item.productId,rows);
          }
          const problems=[],toCreate=[];
          for(const productId of wanted){
            const product=catalogMap.get(productId),items=existingMap.get(productId)||[];
            if(!product){problems.push('Missing staging catalog product: '+productId);continue;}
            if(!['regular','specialty','unclassified'].includes(product.classification))
              problems.push('Unexpected staging classification: '+productId);
            if(items.length>1)problems.push('Duplicate staging inventory items: '+productId);
            if(activeHolds.has(productId))problems.push('Existing active reservation: '+productId);
            if(items.length===1){
              const item=items[0];
              if(item.status!=='active'||Number(item.total)!==0||Number(item.sold)!==0||Number(item.allocations)!==0)
                problems.push('Nonempty/previously used staging inventory item: '+productId);
            }
            toCreate.push(productId);
          }
          if(problems.length)return send({ok:false,error:'Synthetic stock preparation blocked',problems,actionsPerformed:[]},409);
          const statements=[];
          for(const productId of toCreate){
            const info=known[productId];
            // Only staging catalog classifications, and only when still unclassified.
            statements.push(testDb.prepare(`UPDATE commerce_products SET classification=?,updated_at=CURRENT_TIMESTAMP
              WHERE product_id=? AND classification='unclassified'`).bind(info.classification,productId));
            if(!(existingMap.get(productId)||[]).length){
              statements.push(testDb.prepare(`INSERT INTO inventory_items
                (drop_id,product_id,product_name,quantity_total,quantity_sold,status)
                VALUES (?,?,?,0,0,'active')`).bind(dropId,productId,info.name));
            }
            statements.push(testDb.prepare(`UPDATE inventory_items SET quantity_total=1,updated_at=CURRENT_TIMESTAMP
              WHERE drop_id=? AND product_id=? AND status='active' AND quantity_total=0 AND quantity_sold=0`)
              .bind(dropId,productId));
            statements.push(testDb.prepare(`INSERT INTO inventory_allocations
              (inventory_item_id,location_id,quantity_allocated,status)
              SELECT inventory_item_id,?,1,'active' FROM inventory_items
              WHERE drop_id=? AND product_id=? AND status='active' AND quantity_total=1`)
              .bind(onlineId,dropId,productId));
            statements.push(testDb.prepare(`INSERT INTO inventory_movements
              (inventory_item_id,movement_type,from_location_id,to_location_id,quantity,reason,reference_type,reference_id,created_by)
              SELECT inventory_item_id,'baked',NULL,?,1,?,'owner_acceptance_synthetic',?,NULL
              FROM inventory_items WHERE drop_id=? AND product_id=? AND status='active' AND quantity_total=1`)
              .bind(onlineId,'Synthetic stock for isolated Giraffe Pack acceptance; not real baked inventory',
                '4S-'+productId,dropId,productId));
          }
          await testDb.batch(statements);
          return send({ok:true,synthetic:true,acceptanceOnly:true,stockCreated:toCreate,
            paymentAttempted:false,productionInventoryChanged:false,...await readSnapshot()});
        }catch(error){console.warn('4S synthetic acceptance preparation failed',error);
          return send({ok:false,error:'Synthetic acceptance stock preparation failed; inspect staging data/ledger constraints. Transaction rolled back.',actionsPerformed:[]},409);}
      }
      if(request.method==='DELETE'){
        const reservationId=typeof body.reservationId==='string'?body.reservationId:'';
        if(!/^[0-9a-f-]{36}$/i.test(reservationId))return send({ok:false,error:'Invalid reservation ID'},400);
        const existing=await testDb.prepare(`SELECT reservation_id FROM cart_reservations
          WHERE reservation_id=? AND cart_id LIKE 'oba-acceptance-%' AND drop_id=?
          AND status='active' AND checkout_attempt_id IS NULL AND square_order_id IS NULL`)
          .bind(reservationId,dropId).first();
        if(!existing)return send({ok:false,error:'No releasable acceptance hold found'},404);
        const result=await testDb.prepare(`UPDATE cart_reservations SET status='released',updated_at=CURRENT_TIMESTAMP
          WHERE reservation_id=? AND cart_id LIKE 'oba-acceptance-%' AND drop_id=?
          AND status='active' AND checkout_attempt_id IS NULL AND square_order_id IS NULL`)
          .bind(reservationId,dropId).run();
        return send({ok:true,released:(result.meta?.changes||0)===1,paymentAttempted:false});
      }
      if(env.ENABLE_OWNER_PACK_ACCEPTANCE!=='true')
        return send({ok:false,error:'Set ENABLE_OWNER_PACK_ACCEPTANCE=true before isolated hold tests'},409);
      if(body.confirm!=='CREATE ISOLATED TEST HOLD')
        return send({ok:false,error:'Explicit isolated hold confirmation required'},400);
      try{
        const snap=await readSnapshot();
        if(!snap.ready)return send({ok:false,error:'Three acceptance flavors need one Online cookie each',...snap},409);
        const id=crypto.randomUUID(),cartId='oba-acceptance-'+crypto.randomUUID();
        const expiresAt=new Date(Date.now()+15*60*1000).toISOString();
        const commands=[testDb.prepare(`INSERT INTO cart_reservations
          (reservation_id,cart_id,drop_id,status,expires_at,extension_count)
          VALUES (?,?,?,'active',?,0)`).bind(id,cartId,dropId,expiresAt)];
        for(const f of snap.flavors)commands.push(testDb.prepare(`INSERT INTO cart_reservation_items
          (reservation_id,inventory_item_id,quantity) VALUES (?,?,1)`)
          .bind(id,f.inventoryItemId));
        await testDb.batch(commands); // D1 batch atomic; triggers enforce non-oversubscription.
        return send({ok:true,stagingOnly:true,paymentAttempted:false,checkoutAuthorized:false,
          reservationId:id,expiresAt,priceCents:snap.priceCents,flavors:snap.flavors.map(f=>f.productId)},201);
      }catch(error){console.warn('4R acceptance atomic hold rejected',error);
        return send({ok:false,error:'Atomic acceptance hold rejected; no charge attempted'},409);}
    }

    // PHASE 03D.4Q: Owner-only read-only acceptance D1 isolation inspection.
    // This route does not issue holds, adjust stock, toggle checkout or contact Square.
    if (url.pathname === '/crew/giraffe-packs/acceptance-isolation') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const send=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='GET')return send({ok:false,error:'Method Not Allowed'},405);
      const session=await getCrewSession(request,env);
      if(!session)return send({ok:false,error:'Crew authentication required.'},401);
      if(String(session.role||'').toLowerCase()!=='owner')return send({ok:false,error:'Owner access required.'},403);
      const acceptance=env.OBA_ACCEPTANCE_DB;
      if(!acceptance || typeof acceptance.prepare!=='function')
        return send({ok:true,ready:false,readOnly:true,checks:{acceptanceBinding:false},blockers:['OBA_ACCEPTANCE_DB D1 binding is missing.'],publicPackCheckoutEnabled:env.ENABLE_GIRAFFE_PACK_CHECKOUT==='true'});
      const checks={acceptanceBinding:true,squareSandbox:String(env.SQUARE_ENVIRONMENT||'sandbox').toLowerCase()==='sandbox',publicCheckoutDisabled:env.ENABLE_GIRAFFE_PACK_CHECKOUT!=='true',stagingMarkerFound:false,productionPaymentAbsent:false,productionPaymentPresentInPrimary:false};
      const blockers=[];
      if(!checks.squareSandbox)blockers.push('Main Worker is not in Square Sandbox mode.');
      if(!checks.publicCheckoutDisabled)blockers.push('Public Giraffe Pack checkout is enabled; disable it for acceptance setup.');
      try{
        const [stagingMarker,acceptanceProductionPayment,primaryProductionPayment]=await Promise.all([
          acceptance.prepare('SELECT drop_id FROM inventory_drops WHERE drop_id=? LIMIT 1').bind('stage-00c-test').first(),
          acceptance.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1').bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first(),
          env.OBA_DB.prepare('SELECT checkout_attempt_id FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1').bind('09a1fbef-de8d-4ab1-8fa0-d9f0f6c9d910').first()
        ]);
        checks.stagingMarkerFound=Boolean(stagingMarker);
        checks.productionPaymentAbsent=!acceptanceProductionPayment;
        checks.productionPaymentPresentInPrimary=Boolean(primaryProductionPayment);
        if(!checks.stagingMarkerFound)blockers.push('Known staging inventory drop stage-00c-test was not found in acceptance D1.');
        if(!checks.productionPaymentAbsent)blockers.push('Production payment marker exists in acceptance D1: potential production binding overlap.');
        if(!checks.productionPaymentPresentInPrimary)blockers.push('Known production payment marker was not found in primary D1.');
      }catch(error){console.error('Owner acceptance database probe failed',error);blockers.push('Database probe failed; confirm staging schema and both D1 bindings.');}
      return send({ok:true,readOnly:true,ready:blockers.length===0,checks,blockers,
        acceptanceBindingName:'OBA_ACCEPTANCE_DB',productionBindingName:'OBA_DB',
        publicPackCheckoutEnabled:!checks.publicCheckoutDisabled,
        note:'Marker checks are a fail-closed readiness signal, not proof of D1 database IDs. Confirm different D1 database IDs in Cloudflare Bindings before any test writes. No payment, inventory or reservation changes were made.'});
    }

    // PHASE 03D.4O: Crew-only, read-only pack Sandbox acceptance readiness.
    // Does NOT enable checkout, create stock/holds, or contact Square.
    if (url.pathname === '/crew/giraffe-packs/acceptance-readiness') {
      const headers = {...corsHeaders, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'};
      const respond = (data,status=200) => Response.json(data,{status,headers});
      if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
      if (request.method !== 'GET') return respond({ok:false,error:'Method Not Allowed'},405);
      const session = await getCrewSession(request,env);
      if (!session) return respond({ok:false,error:'Crew authentication required.'},401);
      for(const permission of ['products.view','inventory.view']){
        const denied=await requireCrewAccessPermission(env,session,permission,corsHeaders);
        if(denied)return denied;
      }
      const requested = String(url.searchParams.get('planningDropId')||'').trim();
      if (requested && !/^wd-[a-f0-9-]{36}$/.test(requested))
        return respond({ok:false,error:'Invalid planningDropId.'},400);
      try {
        const active = await env.OBA_DB.prepare(`SELECT drop_id,name FROM inventory_drops
          WHERE status='active' ORDER BY created_at DESC LIMIT 1`).first();
        const candidates = await env.OBA_DB.prepare(`SELECT d.drop_id AS planningDropId,
          d.title AS weeklyTitle,d.status AS weeklyStatus, d.created_at AS createdAt,
          l.inventory_drop_id AS inventoryDropId, i.status AS inventoryStatus,i.name AS inventoryName
          FROM commerce_weekly_drops d
          LEFT JOIN commerce_weekly_inventory_links l ON l.planning_drop_id=d.drop_id
          LEFT JOIN inventory_drops i ON i.drop_id=l.inventory_drop_id
          WHERE (? = '' OR d.drop_id=?) ORDER BY d.created_at DESC LIMIT 8`)
          .bind(requested,requested).all();
        const drops=[];
        for (const d of candidates.results||[]) {
          const blockers=[];
          if (d.weeklyStatus!=='ready') blockers.push('Weekly drop must have ready status');
          if (!d.inventoryDropId || d.inventoryStatus!=='active') blockers.push('Linked physical inventory drop must be active');
          if (!active || d.inventoryDropId!==active.drop_id)
            blockers.push('Linked drop differs from active individual-cookie checkout drop');
          const products=await env.OBA_DB.prepare(`SELECT c.product_id AS productId,c.name,
            c.classification,c.published,c.unit_price_approved AS priceApproved,
            c.status,c.product_kind AS productKind
            FROM commerce_weekly_drop_products w JOIN commerce_products c ON c.product_id=w.product_id
            WHERE w.drop_id=? AND w.online_enabled=1 ORDER BY w.sort_order,c.name`)
            .bind(d.planningDropId).all();
          const eligible=[]; const ineligible=[];
          for (const p of products.results||[]) {
            const issues=[];
            if (p.status!=='active'||p.productKind!=='cookie')issues.push('Not an active cookie');
            if (Number(p.published)!==1)issues.push('Not published');
            if (Number(p.priceApproved)!==1)issues.push('Price not approved');
            if (!['regular','specialty'].includes(p.classification))issues.push('Classification incomplete');
            if (issues.length) ineligible.push({productId:p.productId,name:p.name,issues});
            else eligible.push(p);
          }
          if (!eligible.length)blockers.push('No published, price-approved Online cookie flavors');
          const stockRows=d.inventoryDropId ? (await env.OBA_DB.prepare(`
            SELECT i.product_id AS productId,i.inventory_item_id AS inventoryItemId,
              COALESCE(SUM(CASE WHEN a.status='active' AND l.status='active'
                 AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS onlineAllocated
            FROM inventory_items i
            LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id
            LEFT JOIN inventory_locations l ON l.location_id=a.location_id
            WHERE i.drop_id=? AND i.status='active' GROUP BY i.inventory_item_id,i.product_id`)
            .bind(d.inventoryDropId).all()).results||[] : [];
          const holds=d.inventoryDropId ? (await env.OBA_DB.prepare(`
            SELECT ri.inventory_item_id AS inventoryItemId,COALESCE(SUM(ri.quantity),0) AS held
            FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id
            WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
            GROUP BY ri.inventory_item_id`).bind(d.inventoryDropId).all()).results||[] : [];
          const holdsMap=new Map(holds.map(x=>[Number(x.inventoryItemId),Number(x.held||0)]));
          const stockMap=new Map();
          for(const row of stockRows){
            const remaining=Math.max(0,Number(row.onlineAllocated||0)-Number(holdsMap.get(Number(row.inventoryItemId))||0));
            stockMap.set(row.productId,(stockMap.get(row.productId)||0)+remaining);
          }
          const flavors=eligible.map(p=>({productId:p.productId,name:p.name,
            classification:p.classification,onlineAvailable:stockMap.get(p.productId)||0}));
          const totalEligibleOnline=flavors.reduce((n,x)=>n+x.onlineAvailable,0);
          if(totalEligibleOnline<3)blockers.push('Fewer than 3 eligible Online cookies available for a Lil pack');
          drops.push({planningDropId:d.planningDropId,weeklyTitle:d.weeklyTitle,weeklyStatus:d.weeklyStatus,
            inventoryDropId:d.inventoryDropId,inventoryStatus:d.inventoryStatus,inventoryName:d.inventoryName,
            totalEligibleOnline,flavors,ineligible,blockers,
            packSizes:giraffePackSizes().map(({quantity})=>({quantity,stockReady:totalEligibleOnline>=quantity})),
            lilPackStockReady:blockers.length===0});
        }
        return respond({ok:true,readOnly:true,sandboxAcceptanceOnly:true,
          packCheckoutEnabled:env.ENABLE_GIRAFFE_PACK_CHECKOUT==='true',
          activeCheckoutDropId:active?.drop_id||null,activeCheckoutDropName:active?.name||null,
          drops,actionsPerformed:[],
          note:'Stock readiness is not payment authorization. Keep public pack checkout disabled until controlled Sandbox acceptance.'});
      }catch(error){
        console.error('Crew pack acceptance readiness unavailable',error);
        return respond({ok:false,error:'Pack acceptance readiness unavailable.'},503);
      }
    }

    // PHASE 03C.1: Public read-only menu for the future full-size pack builder.
    // Only approved, published products from a ready, active-inventory weekly drop are visible.
    if (url.pathname === '/storefront/giraffe-packs/menu') {
      const headers = { ...corsHeaders, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      const reply = (data, status=200) => Response.json(data, { status, headers });
      if (request.method === 'OPTIONS') return new Response(null, {status:204,headers});
      if (request.method !== 'GET') return reply({ok:false,error:'Method Not Allowed'},405);
      let dropId=url.searchParams.get('planningDropId')||'';
      if (dropId && !/^wd-[a-f0-9-]{36}$/.test(dropId)) return reply({ok:false,error:'Invalid weekly drop ID'},400);
      try {
        // Use the same active physical drop selected by the legacy checkout flow.
        // A ready weekly menu linked to another active drop must not be advertised.
        const checkoutDrop=await env.OBA_DB.prepare(`SELECT drop_id FROM inventory_drops
          WHERE status='active' ORDER BY created_at DESC LIMIT 1`).first();
        if (!checkoutDrop) return reply({ok:true,readOnly:true,checkoutAuthorized:false,
          planningDropId:null,products:[],message:'No active checkout inventory drop'});
        // Without an explicit ID, discover the most recently prepared Online weekly menu.
        // Never expose draft or unlinked inventory; the public builder fails closed.
        if (!dropId) {
          const latest=await env.OBA_DB.prepare(`SELECT d.drop_id AS dropId
            FROM commerce_weekly_drops d
            JOIN commerce_weekly_inventory_links l ON l.planning_drop_id=d.drop_id
            JOIN inventory_drops i ON i.drop_id=l.inventory_drop_id
            WHERE d.status='ready' AND i.status='active' AND l.inventory_drop_id=?
              AND EXISTS (SELECT 1 FROM commerce_weekly_drop_products w
                JOIN commerce_products c ON c.product_id=w.product_id
                WHERE w.drop_id=d.drop_id AND w.online_enabled=1 AND c.published=1
                  AND c.unit_price_approved=1 AND c.status='active'
                  AND c.product_kind='cookie' AND c.classification IN ('regular','specialty'))
            ORDER BY d.created_at DESC LIMIT 1`).bind(checkoutDrop.drop_id).first();
          if (!latest) return reply({ok:true,readOnly:true,checkoutAuthorized:false,
            planningDropId:null,...giraffePackConfig(),products:[],message:'No approved weekly pack menu is available yet'});
          dropId=latest.dropId;
        }
        const menu=await env.OBA_DB.prepare(`SELECT d.status,l.inventory_drop_id AS inventoryDropId,
          i.status AS inventoryStatus
          FROM commerce_weekly_drops d LEFT JOIN commerce_weekly_inventory_links l
          ON l.planning_drop_id=d.drop_id
          LEFT JOIN inventory_drops i ON i.drop_id=l.inventory_drop_id
          WHERE d.drop_id=?`).bind(dropId).first();
        if (!menu || menu.status!=='ready' || menu.inventoryStatus!=='active'
            || menu.inventoryDropId!==checkoutDrop.drop_id)
          return reply({ok:false,error:'This weekly menu is not linked to the active checkout inventory drop'},409);
        const result=await env.OBA_DB.prepare(`SELECT c.product_id AS productId,c.name,
          c.classification,c.image_path AS imagePath,c.google_description AS description,
          c.slug
          FROM commerce_weekly_drop_products w
          JOIN commerce_products c ON c.product_id=w.product_id
          WHERE w.drop_id=? AND w.online_enabled=1
            AND c.published=1 AND c.unit_price_approved=1
            AND c.status='active' AND c.product_kind='cookie'
            AND c.classification IN ('regular','specialty')
          ORDER BY w.sort_order,c.name`).bind(dropId).all();
        const inventory=await env.OBA_DB.prepare(`SELECT i.product_id AS productId, i.inventory_item_id AS itemId,
          COALESCE(SUM(CASE WHEN a.status='active' AND l.status='active' AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS onlineRemaining
          FROM inventory_items i
          LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id
          LEFT JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE i.drop_id=? AND i.status='active' GROUP BY i.product_id,i.inventory_item_id`).bind(menu.inventoryDropId).all();
        const held=await env.OBA_DB.prepare(`SELECT ri.inventory_item_id AS itemId,COALESCE(SUM(ri.quantity),0) AS activeHolds
          FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id
          WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
          GROUP BY ri.inventory_item_id`).bind(menu.inventoryDropId).all();
        const holdByItem=new Map((held.results||[]).map(r=>[Number(r.itemId),Number(r.activeHolds||0)]));
        const stock=new Map();
        for(const r of inventory.results||[]){
          const amount=Math.max(0,Number(r.onlineRemaining||0)-Number(holdByItem.get(Number(r.itemId))||0));
          stock.set(r.productId,(stock.get(r.productId)||0)+amount);
        }
        // Public selection limit, not full physical or Online inventory count.
        const products=(result.results||[]).map(p=>({...p,onlineAvailable:Math.min(13,stock.get(p.productId)||0)}));
        const totalOnlineAvailable=Math.min(13,products.reduce((n,p)=>n+p.onlineAvailable,0));
        return reply({ok:true,readOnly:true,checkoutAuthorized:false,
          planningDropId:dropId,...giraffePackConfig(),
          products,totalOnlineAvailable,packCheckoutEnabled:env.ENABLE_GIRAFFE_PACK_CHECKOUT==='true'});
      } catch(error) {
        console.error('Public pack menu unavailable',error);
        return reply({ok:false,error:'Pack menu temporarily unavailable'},503);
      }
    }

    // PHASE 03C: Public, read-only pack quote. This route never creates holds, orders or payments.
    // Fail closed until the weekly menu is ready and all selected products are published,
    // correctly classified, and individually approved for pricing.
    if (url.pathname === '/storefront/giraffe-packs/quote') {
      const headers = { ...corsHeaders, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      const reply = (data, status = 200) => Response.json(data, { status, headers });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      if (request.method !== 'POST') return reply({ ok:false, error:'Method Not Allowed' },405);
      if (request.headers.get('Origin') !== 'https://ollysbakedassortments.com') return reply({ok:false,error:'Origin not allowed'},403);
      const claimedSize = Number(request.headers.get('Content-Length')||0);
      if (!Number.isFinite(claimedSize) || claimedSize > 4096) return reply({ok:false,error:'Request too large'},413);
      const textBody = await request.text();
      if (textBody.length > 4096) return reply({ok:false,error:'Request too large'},413);
      let body; try { body=JSON.parse(textBody); } catch {return reply({ok:false,error:'Invalid JSON'},400)}
      const packTypes=GIRAFFE_PACK_RULES.sizes;
      const selected=packTypes[body?.size];
      const planningDropId=body?.planningDropId;
      if (!selected || typeof planningDropId!=='string' || !/^wd-[a-f0-9-]{36}$/.test(planningDropId)
          || !Array.isArray(body?.items) || body.items.length<1 || body.items.length>13)
        return reply({ok:false,error:'Invalid pack selection'},400);
      const chosen=new Map(); let selectedQuantity=0;
      for(const entry of body.items){
        const productId=entry?.productId, quantity=entry?.quantity;
        if(typeof productId!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(productId)
          ||!Number.isInteger(quantity)||quantity<1||quantity>13||chosen.has(productId))
          return reply({ok:false,error:'Invalid cookie selections'},400);
        selectedQuantity+=quantity;
        chosen.set(productId,quantity);
      }
      if(selectedQuantity!==selected.quantity)return reply({ok:false,error:'Incorrect pack quantity',required:selected.quantity},400);
      try{
        const menu=await env.OBA_DB.prepare(`SELECT d.status, l.inventory_drop_id AS inventoryDropId,
          i.status AS inventoryStatus
          FROM commerce_weekly_drops d LEFT JOIN commerce_weekly_inventory_links l
          ON l.planning_drop_id=d.drop_id
          LEFT JOIN inventory_drops i ON i.drop_id=l.inventory_drop_id
          WHERE d.drop_id=?`).bind(planningDropId).first();
        if (!menu || menu.status!=='ready' || !menu.inventoryDropId || menu.inventoryStatus!=='active')
          return reply({ok:false,error:'This weekly menu is not available for pack quotes'},409);
        const activeCheckoutDrop=await env.OBA_DB.prepare(`SELECT drop_id FROM inventory_drops
          WHERE status='active' ORDER BY created_at DESC LIMIT 1`).first();
        if (!activeCheckoutDrop || activeCheckoutDrop.drop_id!==menu.inventoryDropId)
          return reply({ok:false,error:'Pack menu inventory is not the active checkout drop',dropMismatch:true},409);
        const products=await env.OBA_DB.prepare(`SELECT c.product_id AS productId,c.name,c.classification,
          c.unit_price_approved AS approved,c.published,c.status,c.product_kind AS kind
          FROM commerce_weekly_drop_products w JOIN commerce_products c ON c.product_id=w.product_id
          WHERE w.drop_id=? AND w.online_enabled=1`).bind(planningDropId).all();
        const permitted=new Map((products.results||[]).map(r=>[r.productId,r]));
        let specialty=0;
        for(const [id,qty] of chosen){
          const p=permitted.get(id);
          if(!p || p.published!==1 && Number(p.published)!==1 || p.status!=='active'
            || p.kind!=='cookie' || !['regular','specialty'].includes(p.classification)
            || Number(p.approved)!==1)
            return reply({ok:false,error:'The selected flavors are not available for online pack quotes'},409);
          if(p.classification==='specialty')specialty+=qty;
        }
        const inventory=await env.OBA_DB.prepare(`SELECT i.product_id AS productId, i.inventory_item_id AS itemId,
          COALESCE(SUM(CASE WHEN a.status='active' AND l.status='active' AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS onlineRemaining
          FROM inventory_items i
          LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id
          LEFT JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE i.drop_id=? AND i.status='active' GROUP BY i.product_id,i.inventory_item_id`).bind(menu.inventoryDropId).all();
        const held=await env.OBA_DB.prepare(`SELECT ri.inventory_item_id AS itemId,COALESCE(SUM(ri.quantity),0) AS activeHolds
          FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id
          WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
          GROUP BY ri.inventory_item_id`).bind(menu.inventoryDropId).all();
        const holdByItem=new Map((held.results||[]).map(r=>[Number(r.itemId),Number(r.activeHolds||0)]));
        const stock=new Map();
        for(const r of inventory.results||[]){
          const amount=Math.max(0,Number(r.onlineRemaining||0)-Number(holdByItem.get(Number(r.itemId))||0));
          stock.set(r.productId,(stock.get(r.productId)||0)+amount);
        }
        const enough=Array.from(chosen).every(([id,qty])=>(stock.get(id)||0)>=qty);
        const price=giraffePackPrice(selected.baseCents,specialty);
        return reply({ok:true,readOnly:true,checkoutAuthorized:false,stockReserved:false,
          configurationVersion:GIRAFFE_PACK_RULES.version,size:body.size,requiredCookies:selected.quantity,baseCents:selected.baseCents,
          specialtyCookies:specialty,specialtySurchargeCents:price.specialtySurchargeCents,
          quotedTotalCents:price.totalCents,available:enough,
          items:Array.from(chosen,([productId,quantity])=>({productId,quantity,available:stock.get(productId)||0}))});
      }catch(error){console.error('Public pack quote unavailable',error);return reply({ok:false,error:'Pack quote temporarily unavailable'},503)}
    }

    // Phase 03D.2C: Public read-only readiness check. Never advertise pack checkout
    // unless it has been deliberately enabled in the production Worker settings.
    if (url.pathname === '/storefront/giraffe-packs/checkout-status') {
      const headers = {...corsHeaders, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'};
      if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
      if (request.method !== 'GET') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers});
      return Response.json({ok:true,packCheckoutEnabled:env.ENABLE_GIRAFFE_PACK_CHECKOUT === 'true'}, {headers});
    }

    // Scoped lifecycle: never mutate a different or payment-linked reservation.
    if (url.pathname === '/storefront/giraffe-packs/hold-lifecycle') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const reply=(data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return reply({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return reply({ok:false,error:'Origin not allowed'},403);
      let body;try{const raw=await request.text();if(raw.length>1000)return reply({ok:false,error:'Request too large'},413);body=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const {cartId,reservationId,action}=body||{};
      if(typeof cartId!=='string'||!uuid.test(cartId)||!['status','release','renew'].includes(action)|| (action!=='status'&&(typeof reservationId!=='string'||!uuid.test(reservationId))))return reply({ok:false,error:'Invalid lifecycle request'},400);
      try {
        const active=()=>env.OBA_DB.prepare(`SELECT r.reservation_id AS reservationId,strftime('%Y-%m-%dT%H:%M:%fZ',r.expires_at) AS expiresAt,r.extension_count AS extensionCount,
          CASE WHEN r.checkout_attempt_id IS NOT NULL OR r.square_order_id IS NOT NULL OR r.square_payment_id IS NOT NULL THEN 1 ELSE 0 END AS protected
          FROM cart_reservations r JOIN giraffe_pack_reservation_details g ON g.reservation_id=r.reservation_id
          WHERE r.cart_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now') LIMIT 1`).bind(cartId).first();
        if(action==='status')return reply({ok:true,reservation:await active(),paymentEnabled:false});
        if(action==='renew'&&env.ENABLE_GIRAFFE_PACK_CHECKOUT!=='true')return reply({ok:false,error:'Renewal disabled'},409);
        const change=action==='release'?"status='released'":"expires_at=datetime(expires_at,'+15 minutes'),extension_count=extension_count+1";
        const renewal=action==='renew'?"AND extension_count=0 AND (julianday(expires_at)-julianday('now'))*86400<=30":"";
        const result=await env.OBA_DB.prepare(`UPDATE cart_reservations SET ${change} WHERE cart_id=? AND reservation_id=? AND status='active' AND julianday(expires_at)>julianday('now') AND checkout_attempt_id IS NULL AND square_order_id IS NULL AND square_payment_id IS NULL AND EXISTS (SELECT 1 FROM giraffe_pack_reservation_details g WHERE g.reservation_id=cart_reservations.reservation_id) ${renewal}`).bind(cartId,reservationId).run();
        const changed=result.meta?.changes===1;
        return reply({ok:changed,reservation:await active(),paymentEnabled:false},changed?200:409);
      }catch(error){console.error('Pack lifecycle unavailable',error);return reply({ok:false,error:'Lifecycle outcome uncertain'},503)}
    }

    // PHASE 03D.1B: Server-authoritative combined-cart preflight.
    // This is a contract/stock readiness check, NOT a hold or payment authorization.
    // The existing /cart-reservation and /checkout routes remain unchanged.
    if (url.pathname === '/storefront/giraffe-packs/cart-plan' ||
        url.pathname === '/storefront/giraffe-packs/cart-hold') {
      const createPackHold = url.pathname === '/storefront/giraffe-packs/cart-hold';
      const headers = { ...corsHeaders, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' };
      const reply = (data,status=200)=>Response.json(data,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return reply({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))
        return reply({ok:false,error:'Origin not allowed'},403);
      const length=Number(request.headers.get('Content-Length')||0);
      if(length>5000)return reply({ok:false,error:'Request too large'},413);
      const raw=await request.text();if(raw.length>5000)return reply({ok:false,error:'Request too large'},413);
      let body;try{body=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
      const multi=Array.isArray(body?.packs);
      if(multi && (body.pack !== undefined || (createPackHold && env.ENABLE_MULTI_PACK_HOLDS !== 'true')))return reply({ok:false,error:'Multi-pack planning only; no hold authorized'},400);
      const packs=multi?body.packs:[body?.pack];
      if(!packs.length||packs.length>8)return reply({ok:false,error:'Invalid pack count'},400);
      const pack=packs[0];
      const cartId=(typeof body?.cartId==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.cartId)) ? body.cartId : null;
      if(createPackHold && !cartId)return reply({ok:false,error:'Valid cartId required for pack hold'},400);
      if(createPackHold && env.ENABLE_GIRAFFE_PACK_CHECKOUT !== 'true')
        return reply({ok:false,error:'Giraffe Pack checkout is not enabled. No cookies have been reserved.',packCheckoutPending:true},409);
      const sizes=GIRAFFE_PACK_RULES.sizes;
      const selected=sizes[pack?.size];
      if(!selected || typeof pack.planningDropId!=='string' || !/^wd-[a-f0-9-]{36}$/.test(pack.planningDropId)
        || !Array.isArray(pack.items) || pack.items.length===0 || pack.items.length>13
        || !Array.isArray(body?.individualItems) || body.individualItems.length>24)
        return reply({ok:false,error:'Invalid combined cart request'},400);
      const aggregated=new Map();let packQuantity=0,individualCents=0,baseCents=0;
      for(const entry of packs){
        const rule=sizes[entry?.size];
        if(!rule || entry.planningDropId!==pack.planningDropId || !Array.isArray(entry.items) || !entry.items.length || entry.items.length>13)
          return reply({ok:false,error:'Invalid pack or mixed weekly drops'},400);
        const ids=new Set();let count=0;
        for(const item of entry.items){
          if(!item || typeof item.productId!=='string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.productId) || !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>13 || ids.has(item.productId))
            return reply({ok:false,error:'Invalid pack flavor selection'},400);
          ids.add(item.productId);count+=item.quantity;
          aggregated.set(item.productId,(aggregated.get(item.productId)||0)+item.quantity);
        }
        if(count!==rule.quantity)return reply({ok:false,error:'Wrong number of cookies for selected pack'},400);
        packQuantity+=count;baseCents+=rule.baseCents;
      }
      const seenIndividuals=new Set();
      for(const item of body.individualItems){
        const product=typeof item?.id==='string' && Object.hasOwn(COOKIE_CATALOG,item.id) ? COOKIE_CATALOG[item.id] : null;
        if(!product || seenIndividuals.has(item.id) || !Number.isInteger(item.quantity)
          || item.quantity<1 || item.quantity>24)
          return reply({ok:false,error:'Invalid individual-cookie selection'},400);
        seenIndividuals.add(item.id);
        aggregated.set(item.id,(aggregated.get(item.id)||0)+item.quantity);
        
      }
      if([...aggregated.values()].some(q=>q>48))return reply({ok:false,error:'Combined flavor quantity limit exceeded'},400);
      try{
        const menu=await env.OBA_DB.prepare(`SELECT d.status,l.inventory_drop_id AS inventoryDropId,i.status AS inventoryStatus
          FROM commerce_weekly_drops d
          LEFT JOIN commerce_weekly_inventory_links l ON l.planning_drop_id=d.drop_id
          LEFT JOIN inventory_drops i ON i.drop_id=l.inventory_drop_id WHERE d.drop_id=?`)
          .bind(pack.planningDropId).first();
        if(!menu || menu.status!=='ready' || !menu.inventoryDropId || menu.inventoryStatus!=='active')
          return reply({ok:false,error:'This pack menu is not ready'},409);
        // Legacy /cart-reservation uses the most recent active physical drop.
        // A combined cart cannot use different drops without breaking settlement.
        const active=await env.OBA_DB.prepare(`SELECT drop_id FROM inventory_drops
          WHERE status='active' ORDER BY created_at DESC LIMIT 1`).first();
        if(!active || active.drop_id!==menu.inventoryDropId)
          return reply({ok:false,error:'Pack menu inventory is not the active checkout drop',dropMismatch:true},409);
        const products=await env.OBA_DB.prepare(`SELECT c.product_id AS productId,c.classification,
          c.published,c.unit_price_cents AS unitPriceCents,c.unit_price_approved AS approved,c.status,c.product_kind AS kind
          FROM commerce_weekly_drop_products w JOIN commerce_products c ON c.product_id=w.product_id
          WHERE w.drop_id=? AND w.online_enabled=1`).bind(pack.planningDropId).all();
        const permitted=new Map((products.results||[]).map(p=>[p.productId,p]));
        let specialty=0;
        for(const item of packs.flatMap(entry=>entry.items)){
          const p=permitted.get(item.productId);
          if(!p || Number(p.published)!==1 || Number(p.approved)!==1 || p.status!=='active'
            || p.kind!=='cookie' || !['regular','specialty'].includes(p.classification))
            return reply({ok:false,error:'Pack contains an unavailable or unapproved flavor'},409);
          if(p.classification==='specialty')specialty+=item.quantity;
        }
        const individualPricing=[];
        for(const item of body.individualItems){
          const p=permitted.get(item.id);
          if(!p || Number(p.published)!==1 || Number(p.approved)!==1 || p.status!=='active' || p.kind!=='cookie' || !['regular','specialty'].includes(p.classification) || !Number.isSafeInteger(p.unitPriceCents) || p.unitPriceCents<1 || p.unitPriceCents>10000)
            return reply({ok:false,error:'Individual cookie has no approved online price'},409);
          if(createPackHold && p.unitPriceCents!==COOKIE_CATALOG[item.id].priceCents)
            return reply({ok:false,error:'Individual price differs from legacy checkout; reservation unavailable',priceMismatch:true},409);
          const lineTotalCents=p.unitPriceCents*item.quantity;
          individualCents+=lineTotalCents;
          individualPricing.push({id:item.id,quantity:item.quantity,unitPriceCents:p.unitPriceCents,lineTotalCents});
        }
        const rows=await env.OBA_DB.prepare(`SELECT i.product_id AS productId,i.inventory_item_id AS itemId,
          COALESCE(SUM(CASE WHEN a.status='active' AND l.status='active'
            AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS onlineRemaining
          FROM inventory_items i LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id
          LEFT JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE i.drop_id=? AND i.status='active'
          GROUP BY i.product_id,i.inventory_item_id`).bind(menu.inventoryDropId).all();
        const holds=await env.OBA_DB.prepare(`SELECT ri.inventory_item_id AS itemId,
          COALESCE(SUM(ri.quantity),0) AS activeHolds FROM cart_reservation_items ri
          JOIN cart_reservations r ON r.reservation_id=ri.reservation_id
          WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now')
            AND (? IS NULL OR r.cart_id<>?)
          GROUP BY ri.inventory_item_id`).bind(menu.inventoryDropId,cartId,cartId).all();
        const heldByItem=new Map((holds.results||[]).map(r=>[Number(r.itemId),Number(r.activeHolds||0)]));
        const availability=new Map();
        for(const row of rows.results||[]){
          const available=Math.max(0,Number(row.onlineRemaining||0)-Number(heldByItem.get(Number(row.itemId))||0));
          availability.set(row.productId,(availability.get(row.productId)||0)+available);
        }
        const lines=[...aggregated].map(([productId,quantity])=>({productId,quantity,available:availability.get(productId)||0}));
        const enough=lines.every(line=>line.available>=line.quantity);
        const packTotalCents=giraffePackPrice(baseCents,specialty).totalCents;
        // 04C.3: deterministic price fingerprint, not a payment authorization.
        const pricingSnapshot={version:GIRAFFE_PACK_RULES.version,planningDropId:pack.planningDropId,
          inventoryDropId:menu.inventoryDropId,
          packs:packs.map(entry=>({size:entry.size,items:entry.items.map(i=>({productId:i.productId,quantity:i.quantity,classification:permitted.get(i.productId).classification})).sort((a,b)=>a.productId.localeCompare(b.productId))})),
          individualPricing:[...individualPricing].sort((a,b)=>a.id.localeCompare(b.id)),
          packTotalCents,individualTotalCents:individualCents,combinedSubtotalCents:packTotalCents+individualCents};
        const pricingFingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(pricingSnapshot)))),b=>b.toString(16).padStart(2,'0')).join('');
        if ((createPackHold || body.expectedPricingFingerprint!==undefined) && body.expectedPricingFingerprint!==pricingFingerprint)
          return reply({ok:false,error:'Pricing changed or a fresh quote is required. Review the updated subtotal.',priceChanged:true,pricingFingerprint,pricingSnapshot},409);
        if (createPackHold) {
          // Phase 03D.2A: Atomic multi-flavor hold + immutable pack pricing snapshot.
          // A pack hold is NOT yet payment-authorized. Legacy checkout explicitly rejects it.
          // Do not overwrite a legacy cart hold or a prior pack hold.
          if (!enough) return reply({ok:false,error:'Insufficient Online inventory for the full batch',inventoryChanged:true,lines},409);
          const existing=await env.OBA_DB.prepare(`SELECT reservation_id FROM cart_reservations
            WHERE cart_id=? AND status='active' AND julianday(expires_at)>julianday('now') LIMIT 1`)
            .bind(cartId).first();
          const replaceId = typeof body.replaceReservationId === 'string' ? body.replaceReservationId : null;
          if(existing && existing.reservation_id !== replaceId)return reply({ok:false,error:'This cart already has an active reservation.',reservationConflict:true},409);
          if(replaceId && (!existing || existing.reservation_id !== replaceId))return reply({ok:false,error:'Existing reservation changed. Review again.',reservationConflict:true},409);
          const inventoryIdByProduct=new Map();
          const ambiguous=new Set();
          for(const r of rows.results||[]){
            if(inventoryIdByProduct.has(r.productId))ambiguous.add(r.productId);
            inventoryIdByProduct.set(r.productId,Number(r.itemId));
          }
          if([...aggregated.keys()].some(id=>ambiguous.has(id)||!inventoryIdByProduct.has(id)))
            return reply({ok:false,error:'Pack inventory is not uniquely configured for this drop'},409);
          if(multi || replaceId){
            const guard=await env.OBA_DB.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger' AND name IN ('oba_reservation_online_guard_insert','oba_multi_hold_cart_guard')`).first();
            if(Number(guard?.n)!==2)return reply({ok:false,error:'Multi-pack reservation safeguards are not installed'},503);
          }
          const reservationId=crypto.randomUUID();
          const expiresAt=new Date(Date.now()+(15*60+30)*1000).toISOString();
          const snapshot=JSON.stringify({size:pack.size,planningDropId:pack.planningDropId,
            ...(multi ? {multiPack:true,packs:pricingSnapshot.packs} : {}),
            items:pack.items.map(i=>({productId:i.productId,quantity:i.quantity})),
            individualItems:body.individualItems.map(i=>({id:i.id,quantity:i.quantity})),pricingFingerprint,pricingSnapshot});
          const statements=[];
          if(replaceId) statements.push(env.OBA_DB.prepare(`UPDATE cart_reservations SET status='released'
            WHERE reservation_id=? AND cart_id=? AND drop_id=? AND status='active'
            AND julianday(expires_at)>julianday('now') AND checkout_attempt_id IS NULL
            AND square_order_id IS NULL AND square_payment_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM giraffe_pack_reservation_details g WHERE g.reservation_id=cart_reservations.reservation_id)`)
            .bind(replaceId,cartId,menu.inventoryDropId));
          statements.push(env.OBA_DB.prepare(`INSERT INTO cart_reservations
            (reservation_id,cart_id,drop_id,status,expires_at,extension_count)
            VALUES (?,?,?,'active',?,0)`).bind(reservationId,cartId,menu.inventoryDropId,expiresAt));
          for(const [productId,quantity] of aggregated){
            statements.push(env.OBA_DB.prepare(`INSERT INTO cart_reservation_items
              (reservation_id,inventory_item_id,quantity) VALUES (?,?,?)`)
              .bind(reservationId,inventoryIdByProduct.get(productId),quantity));
          }
          statements.push(env.OBA_DB.prepare(`INSERT INTO giraffe_pack_reservation_details
            (reservation_id,planning_drop_id,pack_size,pack_total_cents,individual_total_cents,selection_json)
            VALUES (?,?,?,?,?,?)`).bind(reservationId,pack.planningDropId,pack.size,
              packTotalCents,individualCents,snapshot));
          try { await env.OBA_DB.batch(statements); }
          catch(err){console.warn('Giraffe Pack atomic hold failed',err);
            return reply({ok:false,error:'Could not reserve the entire batch. No payment was attempted.',reservationCreated:false},409);}
          const saved=await env.OBA_DB.prepare(`SELECT r.reservation_id AS reservationId,r.expires_at AS expiresAt,
            g.pack_total_cents AS packTotalCents,g.individual_total_cents AS individualTotalCents
            FROM cart_reservations r JOIN giraffe_pack_reservation_details g
            ON g.reservation_id=r.reservation_id WHERE r.reservation_id=? AND r.status='active'`)
            .bind(reservationId).first();
          if(!saved)return reply({ok:false,error:'The pack reservation could not be verified. Do not retry payment.',reservationVerificationFailed:true},500);
          return reply({ok:true,reservationCreated:true,checkoutAuthorized:false,
            paymentEnabled:false,cartId,reservationId:saved.reservationId,expiresAt:saved.expiresAt,
            packTotalCents:saved.packTotalCents,individualTotalCents:saved.individualTotalCents,
            combinedSubtotalCents:Number(saved.packTotalCents)+Number(saved.individualTotalCents),lines},201);
        }
        return reply({ok:true,readOnly:true,checkoutAuthorized:false,reservationCreated:false,
          available:enough,planningDropId:pack.planningDropId,inventoryDropId:menu.inventoryDropId,
          configurationVersion:GIRAFFE_PACK_RULES.version,packCount:packs.length,pack:{size:multi?null:pack.size,quantity:packQuantity,baseCents,
            specialtyCookies:specialty,totalCents:packTotalCents},
          pricingFingerprint,pricingSnapshot,individualPricing,individualTotalCents:individualCents,combinedSubtotalCents:packTotalCents+individualCents,
          lines});
      }catch(error){console.error('Combined cart plan unavailable',error);
        return reply({ok:false,error:'Combined cart validation temporarily unavailable'},503)}
    }

    // PHASE 03A: Crew-only Giraffe Pack quote preview. No checkout, order, or reservation writes.
    if (url.pathname === '/crew/giraffe-packs/preview') {
      const headers={...corsHeaders,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      const reply=(body,status=200)=>Response.json(body,{status,headers});
      if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
      if(request.method!=='POST')return reply({ok:false,error:'Method Not Allowed'},405);
      if(!['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin')))return reply({ok:false,error:'Origin not allowed'},403);
      const session=await getCrewSession(request,env);
      if(!session)return reply({ok:false,error:'Crew authentication required'},401);
      const denied=await requireCrewAccessPermission(env,session,'products.view',corsHeaders);
      if(denied)return denied;
      const length=Number(request.headers.get('Content-Length')||0);
      if(length>5000)return reply({ok:false,error:'Request too large'},413);
      const raw=await request.text();if(raw.length>5000)return reply({ok:false,error:'Request too large'},413);
      let body;try{body=JSON.parse(raw)}catch{return reply({ok:false,error:'Invalid JSON'},400)}
      const sizes=GIRAFFE_PACK_RULES.sizes;
      const size=sizes[body?.size];
      const dropId=String(body?.planningDropId||'');
      if(!size||!/^wd-[a-f0-9-]{36}$/.test(dropId)||!Array.isArray(body?.items)||body.items.length>13)return reply({ok:false,error:'Invalid pack request'},400);
      const counts=new Map();let total=0;
      for(const item of body.items){
        const id=String(item?.productId||''),qty=item?.quantity;
        if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)||!Number.isInteger(qty)||qty<1||qty>13||counts.has(id))return reply({ok:false,error:'Invalid cookie selections'},400);
        total+=qty;counts.set(id,qty);
      }
      if(total!==size.quantity)return reply({ok:false,error:`Select exactly ${size.quantity} cookies`,required:size.quantity,selected:total},400);
      try{
        const planned=await env.OBA_DB.prepare('SELECT drop_id,status FROM commerce_weekly_drops WHERE drop_id=?').bind(dropId).first();
        if(!planned||planned.status==='archived')return reply({ok:false,error:'An active planning menu is required'},409);
        const menu=await env.OBA_DB.prepare(`SELECT s.product_id AS productId,p.name,p.classification,p.unit_price_approved AS priceApproved,p.published,p.status,p.product_kind AS productKind FROM commerce_weekly_drop_products s JOIN commerce_products p ON p.product_id=s.product_id WHERE s.drop_id=? AND s.online_enabled=1`).bind(dropId).all();
        const allowed=new Map((menu.results||[]).map(p=>[p.productId,p]));
        const link=await env.OBA_DB.prepare('SELECT inventory_drop_id AS inventoryDropId FROM commerce_weekly_inventory_links WHERE planning_drop_id=?').bind(dropId).first();
        let availability=new Map();
        if(link){
          const [rows,held]=await Promise.all([
            env.OBA_DB.prepare(`SELECT i.product_id AS productId,COALESCE(SUM(CASE WHEN a.status='active' AND l.location_type='online' THEN a.quantity_allocated ELSE 0 END),0) AS onlineAllocated,MAX(i.quantity_sold) AS sold FROM inventory_items i LEFT JOIN inventory_allocations a ON a.inventory_item_id=i.inventory_item_id LEFT JOIN inventory_locations l ON l.location_id=a.location_id WHERE i.drop_id=? GROUP BY i.product_id`).bind(link.inventoryDropId).all(),
            env.OBA_DB.prepare(`SELECT i.product_id AS productId,COALESCE(SUM(ri.quantity),0) AS held FROM cart_reservation_items ri JOIN cart_reservations r ON r.reservation_id=ri.reservation_id JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id WHERE r.drop_id=? AND r.status='active' AND julianday(r.expires_at)>julianday('now') GROUP BY i.product_id`).bind(link.inventoryDropId).all()
          ]);
          const holds=new Map((held.results||[]).map(x=>[x.productId,Number(x.held||0)]));
          availability=new Map((rows.results||[]).map(x=>[x.productId,{onlineAllocated:Number(x.onlineAllocated||0),held:holds.get(x.productId)||0}]));
        }
        let specialtyCount=0,provisional=false,stockSufficient=!!link;
        const items=[];
        for(const [id,quantity] of counts){
          const p=allowed.get(id);
          if(!p||p.status!=='active'||p.productKind!=='cookie')return reply({ok:false,error:'Selected cookie is not eligible for this weekly Online menu',productId:id},409);
          const a=availability.get(id)||{onlineAllocated:0,held:0};
          const available=Math.max(0,a.onlineAllocated-a.held);
          const classified=p.classification==='regular'||p.classification==='specialty';
          if(!classified||!Number(p.priceApproved))provisional=true;
          if(available<quantity)stockSufficient=false;
          if(p.classification==='specialty')specialtyCount+=quantity;
          items.push({productId:id,name:p.name,quantity,classification:p.classification,priceApproved:Boolean(p.priceApproved),onlineAvailable:available,stockEnough:available>=quantity});
        }
        const price=giraffePackPrice(size.baseCents,specialtyCount);
        const totalCents=price.totalCents;
        return reply({ok:true,previewOnly:true,reservationCreated:false,checkoutAuthorized:false,configurationVersion:GIRAFFE_PACK_RULES.version,planningDropId:dropId,inventoryDropId:link?.inventoryDropId||null,size:body.size,requiredCookies:size.quantity,selectedCookies:total,baseCents:size.baseCents,specialtyCookies:specialtyCount,specialtySurchargeCents:price.specialtySurchargeCents,provisionalTotalCents:totalCents,classificationOrPriceReviewRequired:provisional,stockSufficient,items});
      }catch(error){console.error('Crew pack preview failed',error);return reply({ok:false,error:'Giraffe Pack preview is unavailable'},503)}
    }

    // PHASE 02A: Crew Weekly Drop planning. Separate from inventory_drops, checkout and physical quantities.
    if (url.pathname === '/crew/weekly-drops' || url.pathname === '/crew/weekly-drops/save') {
      const headers = { ...corsHeaders, 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff' };
      const respond = (payload,status=200) => Response.json(payload,{status,headers});
      if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
      const isRead = url.pathname === '/crew/weekly-drops';
      if (request.method !== (isRead ? 'GET' : 'POST')) return respond({ok:false,error:'Method Not Allowed'},405);
      if (!isRead && !['https://ollysbakedassortments.com','https://www.ollysbakedassortments.com',url.origin].includes(request.headers.get('Origin'))) {
        return respond({ok:false,error:'Origin not allowed'},403);
      }
      const session = await getCrewSession(request,env);
      if (!session) return respond({ok:false,error:'Crew authentication required'},401);
      const denied = await requireCrewAccessPermission(env,session,isRead?'products.view':'products.manage',corsHeaders);
      if (denied) return denied;
      try {
        if (isRead) {
          const [dropRows,selectionRows]=await Promise.all([
            env.OBA_DB.prepare(`SELECT drop_id AS dropId,title,status,sales_start_at AS salesStartAt,sales_end_at AS salesEndAt,pickup_start_date AS pickupStartDate,pickup_end_date AS pickupEndDate,notes,created_at AS createdAt,updated_at AS updatedAt FROM commerce_weekly_drops ORDER BY created_at DESC,drop_id DESC LIMIT 100`).all(),
            env.OBA_DB.prepare(`SELECT p.drop_id AS dropId,p.product_id AS productId,p.online_enabled AS onlineEnabled,p.bertha_enabled AS berthaEnabled,p.events_enabled AS eventsEnabled FROM commerce_weekly_drop_products p JOIN commerce_weekly_drops d ON d.drop_id=p.drop_id ORDER BY p.drop_id,p.sort_order,p.product_id`).all()
          ]);
          return respond({ok:true,liveStorefrontConnected:false,inventoryConnected:false,drops:dropRows.results||[],selections:selectionRows.results||[]});
        }
        const claimedLength = Number(request.headers.get('Content-Length')||0);
        if (claimedLength > 32000) return respond({ok:false,error:'Request too large'},413);
        const raw = await request.text();
        if (raw.length > 32000) return respond({ok:false,error:'Request too large'},413);
        let body;try {body=JSON.parse(raw)}catch{return respond({ok:false,error:'Invalid JSON'},400)}
        if (!body || typeof body !== 'object') return respond({ok:false,error:'Invalid drop'},400);
        const id=body.dropId==null?'':String(body.dropId);
        if (id && !/^wd-[a-f0-9-]{36}$/.test(id)) return respond({ok:false,error:'Invalid drop ID'},400);
        const title=typeof body.title==='string'?body.title.trim():'';
        if (!title||title.length>120) return respond({ok:false,error:'Drop title required (max 120 characters)'},400);
        if (!['draft','ready','archived'].includes(body.status)) return respond({ok:false,error:'Invalid drop status'},400);
        const dateFields=['salesStartAt','salesEndAt','pickupStartDate','pickupEndDate'];
        for(const key of dateFields){if(body[key]!=='' && body[key]!==null && typeof body[key]!=='string')return respond({ok:false,error:'Invalid '+key},400)}
        const salesStartAt=body.salesStartAt||null,salesEndAt=body.salesEndAt||null;
        const pickupStartDate=body.pickupStartDate||null,pickupEndDate=body.pickupEndDate||null;
        const dt=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
        const date=/^\d{4}-\d{2}-\d{2}$/;
        if ((salesStartAt&&!dt.test(salesStartAt))||(salesEndAt&&!dt.test(salesEndAt))||(pickupStartDate&&!date.test(pickupStartDate))||(pickupEndDate&&!date.test(pickupEndDate))) return respond({ok:false,error:'Dates must be in valid date/time input format'},400);
        if (Boolean(salesStartAt)!==Boolean(salesEndAt) || (salesStartAt && salesStartAt>=salesEndAt)) return respond({ok:false,error:'Provide a valid start and end sales window'},400);
        if (Boolean(pickupStartDate)!==Boolean(pickupEndDate) || (pickupStartDate && pickupStartDate>pickupEndDate))return respond({ok:false,error:'Provide a valid pickup date range'},400);
        const notes=typeof body.notes==='string'?body.notes.trim():'';
        if(notes.length>2500)return respond({ok:false,error:'Notes too long'},400);
        if (!Array.isArray(body.products)||body.products.length>100) return respond({ok:false,error:'Invalid product selections'},400);
        const seen=new Set();
        for(const p of body.products){
          if(!p||typeof p.productId!=='string'||!(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).test(p.productId)||seen.has(p.productId)||
             ![0,1].includes(p.onlineEnabled)||![0,1].includes(p.berthaEnabled)||![0,1].includes(p.eventsEnabled))return respond({ok:false,error:'Invalid or duplicate product selection'},400);
          seen.add(p.productId);
        }
        if (body.status==='ready' && (!body.products.length || !salesStartAt || !pickupStartDate))return respond({ok:false,error:'Ready status requires flavors, sales dates and pickup dates'},400);
        if(body.products.length){
          const args=body.products.map(p=>p.productId);
          const placeholders=args.map(()=>'?').join(',');
          const existing=await env.OBA_DB.prepare(`SELECT product_id FROM commerce_products WHERE product_id IN (${placeholders}) AND status='active' AND product_kind='cookie'`).bind(...args).all();
          if((existing.results||[]).length!==args.length)return respond({ok:false,error:'Selection includes unknown, inactive or non-cookie products'},400);
        }
        const dropId=id||('wd-'+crypto.randomUUID());
        if(id){
          const prev=await env.OBA_DB.prepare('SELECT drop_id FROM commerce_weekly_drops WHERE drop_id=?').bind(id).first();
          if(!prev)return respond({ok:false,error:'Drop not found'},404);
        }
        const statements=[];
        if(id)statements.push(env.OBA_DB.prepare(`UPDATE commerce_weekly_drops SET title=?,status=?,sales_start_at=?,sales_end_at=?,pickup_start_date=?,pickup_end_date=?,notes=?,updated_at=CURRENT_TIMESTAMP WHERE drop_id=?`).bind(title,body.status,salesStartAt,salesEndAt,pickupStartDate,pickupEndDate,notes,id));
        else statements.push(env.OBA_DB.prepare(`INSERT INTO commerce_weekly_drops (drop_id,title,status,sales_start_at,sales_end_at,pickup_start_date,pickup_end_date,notes,created_by_crew_id) VALUES (?,?,?,?,?,?,?,?,?)`).bind(dropId,title,body.status,salesStartAt,salesEndAt,pickupStartDate,pickupEndDate,notes,String(session.crewUserId)));
        statements.push(env.OBA_DB.prepare('DELETE FROM commerce_weekly_drop_products WHERE drop_id=?').bind(dropId));
        for(const [index,p] of body.products.entries())statements.push(env.OBA_DB.prepare(`INSERT INTO commerce_weekly_drop_products (drop_id,product_id,online_enabled,bertha_enabled,events_enabled,sort_order) VALUES (?,?,?,?,?,?)`).bind(dropId,p.productId,p.onlineEnabled,p.berthaEnabled,p.eventsEnabled,index));
        await env.OBA_DB.batch(statements);
        try{await recordCrewSecurityEvent(env,{eventType:'crew_weekly_drop_saved',crewUserId:Number(session.crewUserId),details:{dropId,status:body.status,productCount:body.products.length}})}catch(error){console.error('Weekly drop audit failed',error)}
        return respond({ok:true,dropId,status:body.status,productCount:body.products.length,liveStorefrontConnected:false});
      } catch(error){console.error('Crew weekly drops error',error);return respond({ok:false,error:'Weekly Drop data unavailable; confirm Phase 02A migration is installed.'},503)}
    }

/* =========================================
   PHASE 03D.4H — PAID CHECKOUT RECONCILIATION REVIEW
   Read-only Crew endpoint. Never repairs inventory or charges Square.
========================================== */
if (url.pathname === '/crew/checkout-reconciliation') {
  const headers = { ...corsHeaders, 'Cache-Control': 'no-store' };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return Response.json({ok:false,error:'Method Not Allowed'}, {status:405,headers});

  const crewSession = await getCrewSession(request, env);
  if (!crewSession) return Response.json({ok:false,error:'Crew authentication required.'}, {status:401,headers});
  const denied = await requireCrewPermission(env, crewSession, 'inventory.view');
  if (denied) return denied;

  const attemptId = String(url.searchParams.get('checkoutAttemptId') || '').trim();
  const orderId = String(url.searchParams.get('squareOrderId') || '').trim();
  if ((!!attemptId === !!orderId) || attemptId.length > 128 || orderId.length > 128) {
    return Response.json({ok:false,error:'Provide exactly one checkoutAttemptId or squareOrderId (max 128 characters).'}, {status:400,headers});
  }

  try {
    const checkout = await env.OBA_DB.prepare(`
      SELECT checkout_attempt_id, square_order_id, square_payment_id,
             payment_status, checkout_status, subtotal_cents, total_cents,
             created_at, updated_at
      FROM checkout_attempts
      WHERE ${attemptId ? 'checkout_attempt_id = ?' : 'square_order_id = ?'}
      LIMIT 1
    `).bind(attemptId || orderId).first();
    if (!checkout) return Response.json({ok:false,error:'Checkout attempt not found.'}, {status:404,headers});

    const reservation = await env.OBA_DB.prepare(`
      SELECT reservation_id, status, drop_id, expires_at, checkout_attempt_id, square_order_id
      FROM cart_reservations
      WHERE checkout_attempt_id = ? AND square_order_id = ?
      ORDER BY created_at DESC LIMIT 1
    `).bind(checkout.checkout_attempt_id, checkout.square_order_id).first();

    const items = reservation ? (await env.OBA_DB.prepare(`
      SELECT ri.inventory_item_id, i.product_name, ri.quantity AS reserved_quantity,
             i.quantity_total AS physical_total, i.quantity_sold AS physical_sold,
             COALESCE((
               SELECT SUM(a.quantity_allocated - a.quantity_sold)
               FROM inventory_allocations a
               JOIN inventory_locations l ON l.location_id = a.location_id
               WHERE a.inventory_item_id = ri.inventory_item_id
                 AND a.status = 'active' AND l.status = 'active'
                 AND l.location_type = 'online'
             ),0) AS online_remaining
      FROM cart_reservation_items ri
      JOIN inventory_items i ON i.inventory_item_id = ri.inventory_item_id
      WHERE ri.reservation_id = ?
      ORDER BY i.product_name, ri.inventory_item_id
    `).bind(reservation.reservation_id).all()).results || [] : [];

    const webhooks = checkout.square_order_id ? (await env.OBA_DB.prepare(`
      SELECT event_id, event_type, payment_status, processing_status,
             received_at, processed_at
      FROM square_webhook_events
      WHERE square_order_id = ?
      ORDER BY received_at DESC LIMIT 20
    `).bind(checkout.square_order_id).all()).results || [] : [];

    const itemReview = items.map(item => ({
      ...item,
      shortfall: Math.max(0, Number(item.reserved_quantity) - Number(item.online_remaining))
    }));
    const recordedShortfall = itemReview.some(item => item.shortfall > 0);
    const paymentCompleted = checkout.payment_status === 'COMPLETED';
    const inventoryConverted = reservation?.status === 'converted';
    const reviewRequired = paymentCompleted && (!inventoryConverted || recordedShortfall);
    return Response.json({
      ok:true, readOnly:true, checkout, reservation,
      items:itemReview, webhooks,
      review:{paymentCompleted,inventoryConverted,recordedShortfall,reviewRequired,
        warning:reviewRequired ? 'Paid checkout requires manual inventory reconciliation review. Do not charge again or change stock from this endpoint.' : null},
      actionsPerformed:[]
    }, {status:200,headers});
  } catch(error) {
    console.error('Crew checkout reconciliation read failed', error);
    return Response.json({ok:false,error:'Reconciliation report unavailable.'}, {status:503,headers});
  }
}

/* =========================================
   PHASE 03D.4K — PAID INVENTORY SETTLEMENT ELIGIBILITY
   Crew-protected, read-only. No financial or inventory writes.
   Never resurrect an expired reservation or silently settle a paid order.
========================================== */
if (url.pathname === '/crew/checkout-settlement-preflight') {
  const headers={...corsHeaders,'Cache-Control':'no-store'};
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='GET')return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers});
  const session=await getCrewSession(request,env);
  if(!session)return Response.json({ok:false,error:'Crew authentication required.'},{status:401,headers});
  const denied=await requireCrewPermission(env,session,'inventory.view');
  if(denied)return denied;
  const attemptId=String(url.searchParams.get('checkoutAttemptId')||'').trim();
  if(!/^[a-f0-9-]{36}$/i.test(attemptId))return Response.json({ok:false,error:'Invalid checkout attempt ID'},{status:400,headers});
  try {
    const checkout=await env.OBA_DB.prepare(`
      SELECT checkout_attempt_id,square_order_id,square_payment_id,payment_status,checkout_status
      FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1
    `).bind(attemptId).first();
    if(!checkout)return Response.json({ok:false,error:'Checkout not found'},{status:404,headers});
    const reservation=await env.OBA_DB.prepare(`
      SELECT reservation_id,drop_id,status,expires_at
      FROM cart_reservations
      WHERE checkout_attempt_id=? AND square_order_id=?
      ORDER BY created_at DESC LIMIT 1
    `).bind(attemptId,checkout.square_order_id).first();
    const rows=reservation?(await env.OBA_DB.prepare(`
      SELECT ri.inventory_item_id,i.product_name,i.drop_id AS inventory_drop_id,
        SUM(ri.quantity) AS required_quantity,
        i.quantity_total,i.quantity_sold,
        COALESCE((SELECT SUM(a.quantity_allocated)
          FROM inventory_allocations a JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE a.inventory_item_id=ri.inventory_item_id AND a.status='active'
            AND l.status='active' AND l.location_type='online'),0) AS online_allocated,
        (SELECT COUNT(*) FROM inventory_allocations a JOIN inventory_locations l ON l.location_id=a.location_id
          WHERE a.inventory_item_id=ri.inventory_item_id AND a.status='active'
            AND l.status='active' AND l.location_type='online') AS online_location_count,
        COALESCE((SELECT SUM(other.quantity) FROM cart_reservation_items other
          JOIN cart_reservations r ON r.reservation_id=other.reservation_id
          WHERE other.inventory_item_id=ri.inventory_item_id AND r.reservation_id!=ri.reservation_id
          AND r.status='active' AND julianday(r.expires_at)>julianday('now')),0) AS other_live_holds
      FROM cart_reservation_items ri JOIN inventory_items i ON i.inventory_item_id=ri.inventory_item_id
      WHERE ri.reservation_id=? GROUP BY ri.inventory_item_id
    `).bind(reservation.reservation_id).all()).results||[]:[];
    const items=rows.map(x=>{
      const need=Number(x.required_quantity),online=Number(x.online_allocated),others=Number(x.other_live_holds),physical=Number(x.quantity_total)-Number(x.quantity_sold);
      const available=Math.max(0,Math.min(online-others,physical-others));
      return {inventoryItemId:x.inventory_item_id,productName:x.product_name,required:need,
        onlineAllocated:online,otherActiveHolds:others,physicalRemaining:physical,
        onlineLocationCount:Number(x.online_location_count),availableForRecovery:available,
        shortfall:Math.max(0,need-available),dropMatches:x.inventory_drop_id===reservation.drop_id};
    });
    const closure=await env.OBA_DB.prepare(`
      SELECT event_id FROM crew_security_events
      WHERE event_id=? AND event_type='checkout_external_resolution' LIMIT 1
    `).bind('checkout-resolution:'+attemptId.toLowerCase()).first();
    const paymentConfirmed=checkout.payment_status==='COMPLETED'&&!!checkout.square_payment_id&&!!checkout.square_order_id;
    const inventoryConverted=reservation?.status==='converted';
    const stockSufficient=items.length>0&&items.every(x=>x.dropMatches&&x.onlineLocationCount===1&&x.shortfall===0);
    const blockers=[];
    if(!paymentConfirmed)blockers.push('Payment is not confirmed COMPLETED.');
    if(!reservation)blockers.push('Linked reservation is missing.');
    else if(inventoryConverted)blockers.push('Reservation is already converted; no recovery is needed.');
    else if(reservation.status!=='active')blockers.push('Reservation is '+reservation.status+'; expired or closed reservations must not be silently reactivated.');
    if(closure)blockers.push('A final external case resolution is already recorded.');
    if(!stockSufficient)blockers.push('Inventory composition, Online allocation, competing holds, or physical stock is insufficient.');
    return Response.json({ok:true,readOnly:true,checkoutAttemptId:attemptId,
      squareOrderId:checkout.square_order_id,paymentConfirmed,reservationStatus:reservation?.status||null,
      inventoryConverted,externallyClosed:!!closure,stockSufficient,items,blockers,
      automaticRecoveryEnabled:false,settlementExecuted:false,
      message:'Eligibility review only. This endpoint never charges, refunds, converts or changes stock.'
    },{status:200,headers});
  }catch(error){console.error('Settlement eligibility review failed',error);
    return Response.json({ok:false,error:'Settlement eligibility report unavailable'},{status:503,headers});}
}

/* =========================================
   PHASE 03D.4I — PAID CHECKOUT EXCEPTION JOURNAL
   A Crew-authenticated, append-only manual review log.
   Does NOT issue refunds, mutate inventory, or convert reservations.
========================================== */
if (url.pathname === '/crew/checkout-recovery-journal') {
  const headers = { ...corsHeaders, 'Cache-Control': 'no-store' };
  if (request.method === 'OPTIONS') return new Response(null, {status:204,headers});
  if (request.method !== 'GET' && request.method !== 'POST') return Response.json({ok:false,error:'Method Not Allowed'}, {status:405,headers});
  if (request.method === 'POST' && !hasAllowedCrewOrigin(request)) return Response.json({ok:false,error:'Origin not allowed'}, {status:403,headers});
  const session = await getCrewSession(request,env);
  if (!session) return Response.json({ok:false,error:'Crew authentication required.'},{status:401,headers});
  const denied = await requireCrewPermission(env,session,request.method === 'POST' ? 'inventory.adjust' : 'inventory.view');
  if (denied) return denied;
  let attemptId;
  let body;
  if (request.method === 'GET') {
    attemptId = String(url.searchParams.get('checkoutAttemptId')||'').trim();
  } else {
    if (Number(request.headers.get('Content-Length')||0)>4096) return Response.json({ok:false,error:'Request too large'},{status:413,headers});
    const raw = await request.text();
    if (raw.length>4096) return Response.json({ok:false,error:'Request too large'},{status:413,headers});
    try {body=JSON.parse(raw)} catch {return Response.json({ok:false,error:'Invalid JSON'},{status:400,headers});}
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ok:false,error:'Invalid review'},{status:400,headers});
    attemptId=String(body.checkoutAttemptId||'').trim();
  }
  if (!/^[a-f0-9-]{36}$/i.test(attemptId)) return Response.json({ok:false,error:'Invalid checkout attempt ID'},{status:400,headers});
  try {
    const attempt=await env.OBA_DB.prepare(`
      SELECT checkout_attempt_id,square_order_id,square_payment_id,payment_status,checkout_status
      FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1
    `).bind(attemptId).first();
    if (!attempt) return Response.json({ok:false,error:'Checkout not found'},{status:404,headers});
    if (attempt.payment_status !== 'COMPLETED' || !attempt.square_payment_id || !attempt.square_order_id) {
      return Response.json({ok:false,error:'Only confirmed paid checkouts can enter this journal'},{status:409,headers});
    }
    const eventType='checkout_manual_recovery_review';
    if (request.method === 'POST') {
      const choices=['investigating','escalated','refund_verified_externally','fulfillment_verified_externally'];
      const action=String(body.action||'');
      const note=typeof body.note==='string'?body.note.trim():'';
      const key=String(body.requestId||'');
      if (!choices.includes(action) || note.length<10 || note.length>1500 || !/^[a-f0-9-]{36}$/i.test(key)) {
        return Response.json({ok:false,error:'Choose a valid review action, provide a 10–1500 character note and a UUID requestId'},{status:400,headers});
      }
      // The same requestId cannot create a second log entry on retries.
      const eventId='checkout-review:'+key.toLowerCase();
      const details={checkoutAttemptId:attemptId,squareOrderId:attempt.square_order_id,
        squarePaymentId:attempt.square_payment_id,action,note,
        noPaymentOrInventoryChanges:true};
      const result=await env.OBA_DB.prepare(`
        INSERT OR IGNORE INTO crew_security_events(event_id,event_type,crew_user_id,details_json)
        VALUES(?,?,?,?)
      `).bind(eventId,eventType,Number(session.crewUserId),JSON.stringify(details)).run();
      const prior=await env.OBA_DB.prepare(`
        SELECT details_json FROM crew_security_events WHERE event_id=? AND event_type=?
      `).bind(eventId,eventType).first();
      if (!prior || prior.details_json!==JSON.stringify(details)) {
        return Response.json({ok:false,error:'Review requestId was already used for a different action'},{status:409,headers});
      }
      return Response.json({ok:true,recorded:true,duplicate:Number(result.meta?.changes||0)===0,
        paymentStatus:attempt.payment_status,checkoutStatus:attempt.checkout_status,
        inventoryChanged:false,paymentChanged:false,reservationConverted:false,
        message:'Manual review recorded. Square and inventory remain unchanged.'},{status:200,headers});
    }
    // Use json_extract to filter on the checkout ID; never expose unrelated audit entries.
    const rows=await env.OBA_DB.prepare(`
      SELECT event_id,crew_user_id,details_json,created_at
      FROM crew_security_events
      WHERE event_type=? AND json_valid(details_json)=1
        AND json_extract(details_json,'$.checkoutAttemptId')=?
      ORDER BY created_at DESC,event_id DESC LIMIT 50
    `).bind(eventType,attemptId).all();
    const entries=(rows.results||[]).map(row=>{
      const details=JSON.parse(row.details_json);
      return {eventId:row.event_id,crewUserId:row.crew_user_id,
        action:details.action,note:details.note,createdAt:row.created_at};
    });
    return Response.json({ok:true,readOnly:true,checkoutAttemptId:attemptId,
      paymentStatus:attempt.payment_status,checkoutStatus:attempt.checkout_status,
      entries,actionsPerformed:[]},{status:200,headers});
  } catch(error) {
    console.error('Crew checkout recovery journal failed',error);
    return Response.json({ok:false,error:'Recovery journal unavailable'},{status:503,headers});
  }
}

/* =========================================
   PHASE 03D.4J — EXTERNALLY VERIFIED CASE RESOLUTION
   Owner-only, append-only resolution record. This NEVER calls Square,
   changes a checkout/reservation status, or writes inventory quantities.
   A verified external resolution is not inventory reconciliation.
========================================== */
if (url.pathname === '/crew/checkout-resolution') {
  const headers={...corsHeaders,'Cache-Control':'no-store'};
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if(!['GET','POST'].includes(request.method)) return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers});
  if(request.method==='POST'&&!hasAllowedCrewOrigin(request)) return Response.json({ok:false,error:'Origin not allowed'},{status:403,headers});
  const session=await getCrewSession(request,env);
  if(!session) return Response.json({ok:false,error:'Crew authentication required.'},{status:401,headers});
  const denied=await requireCrewPermission(env,session,request.method==='POST'?'inventory.adjust':'inventory.view');
  if(denied) return denied;
  let body=null;
  if(request.method==='POST') {
    if(Number(request.headers.get('Content-Length')||0)>4096) return Response.json({ok:false,error:'Request too large'},{status:413,headers});
    const raw=await request.text();
    if(raw.length>4096) return Response.json({ok:false,error:'Request too large'},{status:413,headers});
    try{body=JSON.parse(raw)}catch{return Response.json({ok:false,error:'Invalid JSON'},{status:400,headers});}
    if(!body||typeof body!=='object'||Array.isArray(body)) return Response.json({ok:false,error:'Invalid request'},{status:400,headers});
  }
  const attemptId=String(request.method==='GET'?url.searchParams.get('checkoutAttemptId')||'':body.checkoutAttemptId||'').trim();
  if(!/^[a-f0-9-]{36}$/i.test(attemptId)) return Response.json({ok:false,error:'Invalid checkout attempt ID'},{status:400,headers});
  const eventId='checkout-resolution:'+attemptId.toLowerCase();
  const eventType='checkout_external_resolution';
  try {
    const attempt=await env.OBA_DB.prepare(`
      SELECT checkout_attempt_id,square_order_id,square_payment_id,payment_status,checkout_status
      FROM checkout_attempts WHERE checkout_attempt_id=? LIMIT 1
    `).bind(attemptId).first();
    if(!attempt) return Response.json({ok:false,error:'Checkout not found'},{status:404,headers});
    const reservation=await env.OBA_DB.prepare(`
      SELECT reservation_id,status FROM cart_reservations
      WHERE checkout_attempt_id=? AND square_order_id=? ORDER BY created_at DESC LIMIT 1
    `).bind(attemptId,attempt.square_order_id).first();
    const prior=await env.OBA_DB.prepare(`
      SELECT event_id,crew_user_id,created_at,details_json FROM crew_security_events
      WHERE event_id=? AND event_type=? LIMIT 1
    `).bind(eventId,eventType).first();
    if(request.method==='GET') {
      const result=prior?JSON.parse(prior.details_json):null;
      return Response.json({ok:true,readOnly:true,resolved:!!prior,
        resolution:prior?{action:result.action,evidence:result.evidence,externalReference:result.externalReference,
          crewUserId:prior.crew_user_id,createdAt:prior.created_at}:null,
        paymentStatus:attempt.payment_status,checkoutStatus:attempt.checkout_status,
        reservationStatus:reservation?.status||null,
        inventoryConverted:reservation?.status==='converted',paymentChanged:false,inventoryChanged:false
      },{status:200,headers});
    }
    if(String(session.role||'').toLowerCase()!=='owner')return Response.json({ok:false,error:'Owner approval required for case closure.'},{status:403,headers});
    if(attempt.payment_status!=='COMPLETED'||!attempt.square_payment_id||!attempt.square_order_id)return Response.json({ok:false,error:'Only confirmed paid checkouts may be resolved here.'},{status:409,headers});
    if(reservation?.status==='converted')return Response.json({ok:false,error:'Inventory already converted; use normal order workflow.'},{status:409,headers});
    const action=String(body.action||'');
    const evidence=typeof body.evidence==='string'?body.evidence.trim():'';
    const externalReference=typeof body.externalReference==='string'?body.externalReference.trim():'';
    if(!['refund_verified_externally','fulfillment_verified_externally','sandbox_test_closed'].includes(action)||
       evidence.length<20||evidence.length>1500||externalReference.length<4||externalReference.length>180||
       body.confirmation!=='CLOSE WITHOUT INVENTORY CHANGES'){
      return Response.json({ok:false,error:'Choose a supported outcome, enter at least 20 characters of evidence, an external reference (4–180 characters), and exact confirmation.'},{status:400,headers});
    }
    if(action==='sandbox_test_closed'&&String(env.SQUARE_ENVIRONMENT||'sandbox').toLowerCase()!=='sandbox'){
      return Response.json({ok:false,error:'Sandbox case closure is unavailable outside the Square Sandbox environment.'},{status:409,headers});
    }
    if(prior)return Response.json({ok:false,error:'This checkout already has a recorded final resolution. No second closure is permitted.'},{status:409,headers});
    const details={checkoutAttemptId:attemptId,squareOrderId:attempt.square_order_id,
      squarePaymentId:attempt.square_payment_id,action,evidence,externalReference,
      noPaymentOrInventoryChanges:true,inventoryNotConverted:true};
    const result=await env.OBA_DB.prepare(`
      INSERT OR IGNORE INTO crew_security_events(event_id,event_type,crew_user_id,details_json)
      VALUES(?,?,?,?)
    `).bind(eventId,eventType,Number(session.crewUserId),JSON.stringify(details)).run();
    if(Number(result.meta?.changes||0)!==1)return Response.json({ok:false,error:'A resolution already exists; reload the case.'},{status:409,headers});
    return Response.json({ok:true,resolved:true,action,inventoryChanged:false,paymentChanged:false,
      inventoryConverted:false,message:'External resolution recorded. Square, checkout status and inventory remain unchanged.'},{status:200,headers});
  }catch(error){console.error('Crew checkout resolution failed',error);return Response.json({ok:false,error:'Resolution workflow unavailable'},{status:503,headers});}
}

if (url.pathname === '/crew/inventory') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'GET') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE CREW PERMISSION
  ========================================== */

  const permissionDenied =
    await requireCrewPermission(
      env,
      crewSession,
      'inventory.view'
    );

  if (permissionDenied) {
    return permissionDenied;
  }


  try {

    /* =========================================
       EXPIRE STALE RESERVATIONS
    ========================================== */

    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations

        SET
          status = 'expired',
          updated_at = CURRENT_TIMESTAMP

        WHERE
          status = 'active'
          AND julianday(expires_at) <=
              julianday('now')
      `)
      .run();


    /* =========================================
       ACTIVE DROP
    ========================================== */

    const checkoutDrop =
      await env.OBA_DB
        .prepare(`
          SELECT
            drop_id,
            name,
            sales_start_at,
            sales_end_at,
            fulfillment_start_date,
            fulfillment_end_date,
            status

          FROM inventory_drops

          WHERE status = 'active'

          ORDER BY created_at DESC

          LIMIT 1
        `)
        .first();


    const requestedDropId = url.searchParams.get('dropId');
    const inventoryDrops = (await env.OBA_DB.prepare(`SELECT drop_id AS dropId, name, status FROM inventory_drops WHERE status IN ('draft','active') ORDER BY created_at DESC`).all()).results || [];
    const activeDrop = requestedDropId === null ? checkoutDrop : await env.OBA_DB.prepare(`SELECT * FROM inventory_drops WHERE drop_id = ? AND status IN ('draft','active')`).bind(requestedDropId).first();
    if (requestedDropId !== null && !activeDrop) return Response.json({ok:false,error:'Selected inventory drop is unavailable.'},{status:404,headers:{...corsHeaders,'Cache-Control':'no-store'}});
    if (!activeDrop) {
      return Response.json(
        {
          ok: true,
          inventoryDrops,
          activeCheckoutDropId: checkoutDrop?.drop_id ?? null,
          drop: null,
          locations: [],
          items: [],
          summary: {
            totalPhysical: 0,
            totalSold: 0,
            totalReserved: 0,
            totalOnlineAvailable: 0
          }
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       ACTIVE INVENTORY LOCATIONS
    ========================================== */

    const locationsResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            event_id,
            status

          FROM inventory_locations

          WHERE status = 'active'

          ORDER BY
            CASE location_type
              WHEN 'kitchen' THEN 1
              WHEN 'online' THEN 2
              WHEN 'bertha' THEN 3
              WHEN 'event' THEN 4
              ELSE 5
            END,
            name
        `)
        .all();

    const locations =
      (locationsResult.results ?? [])
        .map(location => ({
          locationId:
            location.location_id,

          name:
            location.name,

          locationType:
            location.location_type,

          eventId:
            location.event_id ?? null,

          status:
            location.status
        }));


    /* =========================================
       DROP INVENTORY + ALLOCATIONS
    ========================================== */

    const inventoryResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,
            i.status AS inventory_status,

            a.location_id,
            a.quantity_allocated,
            a.status AS allocation_status

          FROM inventory_items AS i

          LEFT JOIN inventory_allocations AS a
            ON a.inventory_item_id =
               i.inventory_item_id

          WHERE
            i.drop_id = ?

          ORDER BY
            i.inventory_item_id,
            a.location_id
        `)
        .bind(activeDrop.drop_id)
        .all();


    /* =========================================
       ACTIVE RESERVATIONS
    ========================================== */

    const reservationsResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            ri.inventory_item_id,

            COALESCE(
              SUM(ri.quantity),
              0
            ) AS quantity_reserved,

            COUNT(
              DISTINCT r.reservation_id
            ) AS active_cart_count

          FROM cart_reservation_items AS ri

          INNER JOIN cart_reservations AS r
            ON r.reservation_id =
               ri.reservation_id

          WHERE
            r.drop_id = ?
            AND r.status = 'active'
            AND julianday(r.expires_at) >
                julianday('now')

          GROUP BY
            ri.inventory_item_id
        `)
        .bind(activeDrop.drop_id)
        .all();


    const reservationByItem =
      new Map(
        (reservationsResult.results ?? [])
          .map(row => [
            Number(row.inventory_item_id),
            {
              reserved:
                Number(
                  row.quantity_reserved
                ),

              activeCartCount:
                Number(
                  row.active_cart_count
                )
            }
          ])
      );


    /* =========================================
       BUILD INVENTORY ITEMS
    ========================================== */

    const itemMap = new Map();


    for (
      const row
      of (inventoryResult.results ?? [])
    ) {

      const inventoryItemId =
        Number(row.inventory_item_id);


      if (!itemMap.has(inventoryItemId)) {

        const reservation =
          reservationByItem.get(
            inventoryItemId
          ) ?? {
            reserved: 0,
            activeCartCount: 0
          };


        itemMap.set(
          inventoryItemId,
          {
            inventoryItemId,

            productId:
              row.product_id,

            productName:
              row.product_name,

            total:
              Number(
                row.quantity_total
              ),

            sold:
              Number(
                row.quantity_sold
              ),

            reserved:
              reservation.reserved,

            activeCartCount:
              reservation.activeCartCount,

            status:
              row.inventory_status,

            locations: {},

            physicalUnsold: 0,

            onlineAllocated: 0,

            onlineAvailable: 0,

            unaccounted: 0
          }
        );
      }


      const item =
        itemMap.get(
          inventoryItemId
        );


      if (row.location_id) {

        const allocated =
          Number(
            row.quantity_allocated
          );


        item.locations[
          row.location_id
        ] = {
          quantity:
            allocated,

          status:
            row.allocation_status
        };


        if (
          row.allocation_status ===
          'active'
        ) {
          item.physicalUnsold +=
            allocated;
        }


        if (
          row.location_id === 'online' &&
          row.allocation_status ===
            'active'
        ) {
          item.onlineAllocated =
            allocated;
        }
      }
    }


    /* =========================================
       FINALIZE AVAILABILITY
    ========================================== */

    const items =
      Array.from(
        itemMap.values()
      )
        .map(item => {

          /*
           * Reservations belong to the
           * Online Orders inventory pool.
           *
           * Staff sees exact numbers.
           */
          item.onlineAvailable =
            Math.max(
              0,
              item.onlineAllocated -
              item.reserved
            );


          /*
           * This should normally equal zero.
           *
           * It acts as a reconciliation signal:
           *
           * master unsold inventory
           * minus location allocations.
           */
          item.unaccounted =
            Math.max(
              0,
              (
                item.total -
                item.sold
              ) -
              item.physicalUnsold
            );


          return item;
        });


    /* =========================================
       CREW INVENTORY SUMMARY
    ========================================== */

    const summary =
      items.reduce(
        (totals, item) => {

          totals.totalPhysical +=
            item.physicalUnsold;

          totals.totalSold +=
            item.sold;

          totals.totalReserved +=
            item.reserved;

          totals.totalOnlineAvailable +=
            item.onlineAvailable;

          return totals;
        },
        {
          totalPhysical: 0,
          totalSold: 0,
          totalReserved: 0,
          totalOnlineAvailable: 0
        }
      );


    /* =========================================
       RESPONSE
    ========================================== */

    return Response.json(
      {
        ok: true,
          inventoryDrops,
          activeCheckoutDropId: checkoutDrop?.drop_id ?? null,

        drop: {
          dropId:
            activeDrop.drop_id,

          name:
            activeDrop.name,

          salesStartAt:
            activeDrop.sales_start_at,

          salesEndAt:
            activeDrop.sales_end_at,

          fulfillmentStartDate:
            activeDrop
              .fulfillment_start_date,

          fulfillmentEndDate:
            activeDrop
              .fulfillment_end_date,

          status:
            activeDrop.status
        },

        locations,

        items,

        summary
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );


  } catch (error) {

    console.error(
      'Crew inventory overview error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to load crew inventory.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   ADD BAKED INVENTORY
========================================== */


/* =========================================
   PUBLIC REVIEWS API
   Published-only, presentation-safe data.
========================================= */

if (url.pathname === '/reviews/public') {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  if (request.method !== 'GET') return Response.json({ok:false,error:'Method Not Allowed'},{status:405,headers:{...corsHeaders,'Cache-Control':'public, max-age=60'}});

  const publicHeaders={...corsHeaders,'Cache-Control':'public, max-age=120, s-maxage=300','Content-Type':'application/json; charset=utf-8'};
  try {
    // Keep the public query deliberately simple and D1-safe. Relationships and
    // images are fetched separately rather than through correlated JSON SQL so
    // one presentation field cannot take down the entire public review feed.
    const [reviewRows, linkRows, imageRows, stats, cookieRows] = await Promise.all([
      env.OBA_DB.prepare(`SELECT review_pk,review_id,reviewer_name,rating,review_type,original_review_text,review_date,source,source_url,featured_priority
        FROM reviews WHERE status='published'
        ORDER BY featured_priority DESC,review_date DESC,review_pk DESC`).all(),
      env.OBA_DB.prepare(`SELECT l.review_id,l.cookie_id
        FROM review_cookie_links l JOIN reviews r ON r.review_id=l.review_id
        WHERE r.status='published'
        ORDER BY l.review_id,l.cookie_id`).all(),
      env.OBA_DB.prepare(`SELECT i.review_id,i.image_path,i.sort_order
        FROM review_images i JOIN reviews r ON r.review_id=i.review_id
        WHERE r.status='published'
        ORDER BY i.review_id,i.sort_order,i.image_path`).all(),
      env.OBA_DB.prepare(`SELECT
        COUNT(*) review_count,
        ROUND(AVG(rating),2) average_rating,
        SUM(CASE WHEN rating=5 THEN 1 ELSE 0 END) five_star_count,
        ROUND(100.0*SUM(CASE WHEN rating=5 THEN 1 ELSE 0 END)/NULLIF(COUNT(*),0),1) five_star_percentage,
        SUM(CASE WHEN original_review_text IS NOT NULL AND trim(original_review_text)<>'' THEN 1 ELSE 0 END) written_review_count,
        SUM(CASE WHEN source='google' THEN 1 ELSE 0 END) google_review_count,
        SUM(CASE WHEN source='hotplate' THEN 1 ELSE 0 END) hotplate_review_count,
        SUM(CASE WHEN review_type='cookie' THEN 1 ELSE 0 END) cookie_review_count,
        (SELECT COUNT(DISTINCT l.cookie_id) FROM review_cookie_links l JOIN reviews pr ON pr.review_id=l.review_id WHERE pr.status='published') distinct_cookies_reviewed,
        MAX(review_date) latest_review_date
        FROM reviews WHERE status='published'`).first(),
      env.OBA_DB.prepare(`SELECT l.cookie_id,COUNT(*) review_count,ROUND(AVG(r.rating),2) average_rating,
        SUM(CASE WHEN r.rating=5 THEN 1 ELSE 0 END) five_star_count,MAX(r.review_date) latest_review_date
        FROM review_cookie_links l JOIN reviews r ON r.review_id=l.review_id
        WHERE r.status='published' GROUP BY l.cookie_id ORDER BY review_count DESC,average_rating DESC,l.cookie_id`).all()
    ]);

    const cookiesById=new Map(REVIEW_COOKIE_CATALOG.map(c=>[c.cookieId,c]));
    const cookieIdsByReview=new Map();
    for (const row of (linkRows.results||[])) {
      if (!cookieIdsByReview.has(row.review_id)) cookieIdsByReview.set(row.review_id,[]);
      cookieIdsByReview.get(row.review_id).push(row.cookie_id);
    }
    const imagePathsByReview=new Map();
    for (const row of (imageRows.results||[])) {
      if (!imagePathsByReview.has(row.review_id)) imagePathsByReview.set(row.review_id,[]);
      imagePathsByReview.get(row.review_id).push(row.image_path);
    }

    const reviews=(reviewRows.results||[]).map(row=>({
      reviewId:row.review_id,
      reviewerDisplayName:row.reviewer_name,
      rating:Number(row.rating),
      reviewType:row.review_type,
      reviewText:row.original_review_text||null,
      reviewDate:row.review_date,
      source:row.source,
      sourceUrl:row.source_url||null,
      featuredPriority:Number(row.featured_priority||0),
      cookies:(cookieIdsByReview.get(row.review_id)||[]).map(id=>cookiesById.get(id)).filter(Boolean),
      imagePaths:imagePathsByReview.get(row.review_id)||[]
    }));
    const cookies=(cookieRows.results||[]).map(row=>({
      cookie:cookiesById.get(row.cookie_id)||{cookieId:row.cookie_id,name:row.cookie_id,slug:''},
      reviewCount:Number(row.review_count||0),averageRating:Number(row.average_rating||0),
      fiveStarCount:Number(row.five_star_count||0),latestReviewDate:row.latest_review_date||null
    }));
    return new Response(JSON.stringify({ok:true,stats:{
      reviewCount:Number(stats?.review_count||0),averageRating:Number(stats?.average_rating||0),fiveStarCount:Number(stats?.five_star_count||0),
      fiveStarPercentage:Number(stats?.five_star_percentage||0),writtenReviewCount:Number(stats?.written_review_count||0),
      googleReviewCount:Number(stats?.google_review_count||0),hotplateReviewCount:Number(stats?.hotplate_review_count||0),
      cookieReviewCount:Number(stats?.cookie_review_count||0),distinctCookiesReviewed:Number(stats?.distinct_cookies_reviewed||0),latestReviewDate:stats?.latest_review_date||null
    },cookies,reviews}),{status:200,headers:publicHeaders});
  } catch (error) {
    console.error('Public reviews API failed',error);
    return new Response(JSON.stringify({ok:false,error:'Review data is temporarily unavailable.'}),{status:500,headers:{...publicHeaders,'Cache-Control':'no-store'}});
  }
}

/* =========================================
   CREW REVIEWS MANAGER API
========================================= */

if (url.pathname.startsWith('/crew/reviews')) {
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:corsHeaders});
  const crewSession = await getCrewSession(request,env);
  if (!crewSession) return Response.json({ok:false,error:'Authentication required.'},{status:401,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const permissions = await getCrewEffectivePermissions(env,crewSession);
  const deny = key => !permissions[key] && String(crewSession.role).toLowerCase() !== 'owner';
  const json = (data,status=200) => Response.json(data,{status,headers:{...corsHeaders,'Cache-Control':'no-store'}});
  const actorId = Number(crewSession.crewUserId);

  if (url.pathname === '/crew/reviews/cookies') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view')) return json({ok:false,error:'You do not have permission to view Reviews.'},403);
    return json({ok:true,cookies:REVIEW_COOKIE_CATALOG});
  }

  if (url.pathname === '/crew/reviews/overview') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view')) return json({ok:false,error:'You do not have permission to view Reviews.'},403);
    const sharedQueueSql = ` AND r.access_scope='shared'`;
    const [counts, mine, team, stats, myQueueRows, teamQueueRows] = await Promise.all([
      env.OBA_DB.prepare(`SELECT status,COUNT(*) count FROM reviews GROUP BY status`).all(),
      env.OBA_DB.prepare(`SELECT status,COUNT(*) count FROM reviews WHERE imported_by_crew_user_id=? OR finalized_by_crew_user_id=? GROUP BY status`).bind(actorId,actorId).all(),
      env.OBA_DB.prepare(`SELECT status,COUNT(*) count FROM reviews r WHERE status IN ('final','verified')${sharedQueueSql} GROUP BY status`).all(),
      env.OBA_DB.prepare(`SELECT
        SUM(CASE WHEN status IN ('final','verified','published') THEN 1 ELSE 0 END) final_count,
        AVG(CASE WHEN status IN ('final','verified','published') THEN rating END) final_avg,
        SUM(CASE WHEN status IN ('verified','published') THEN 1 ELSE 0 END) verified_count,
        AVG(CASE WHEN status IN ('verified','published') THEN rating END) verified_avg,
        SUM(CASE WHEN status='published' THEN 1 ELSE 0 END) published_count,
        AVG(CASE WHEN status='published' THEN rating END) published_avg
        FROM reviews`).first(),
      env.OBA_DB.prepare(`SELECT r.review_id,r.reviewer_name,r.rating,r.source,r.status,r.queue_entered_at,r.updated_at FROM reviews r WHERE r.status!='trash' AND (r.imported_by_crew_user_id=? OR r.finalized_by_crew_user_id=?) ORDER BY CASE r.status WHEN 'rough' THEN 1 WHEN 'final' THEN 2 WHEN 'verified' THEN 3 ELSE 4 END,coalesce(r.queue_entered_at,r.updated_at) ASC,r.review_pk ASC LIMIT 100`).bind(actorId,actorId).all(),
      env.OBA_DB.prepare(`SELECT r.review_id,r.reviewer_name,r.rating,r.source,r.status,r.access_scope,r.queue_entered_at,r.updated_at FROM reviews r WHERE r.status IN ('rough','final','verified')${sharedQueueSql} ORDER BY CASE r.status WHEN 'final' THEN 1 WHEN 'verified' THEN 2 WHEN 'rough' THEN 3 ELSE 4 END,coalesce(r.queue_entered_at,r.updated_at) ASC,r.review_pk ASC LIMIT 150`).all()
    ]);
    return json({ok:true,counts:counts.results||[],myCounts:mine.results||[],teamCounts:team.results||[],stats,myQueue:myQueueRows.results||[],teamQueue:teamQueueRows.results||[],trashVisible:permissions['reviews.trash_view']===true||['owner','manager'].includes(String(crewSession.role).toLowerCase())});
  }

  if (url.pathname === '/crew/reviews/stats') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view')) return json({ok:false,error:'You do not have permission to view Reviews.'},403);
    const scopes = await env.OBA_DB.prepare(`SELECT
      SUM(CASE WHEN status IN ('final','verified','published') THEN 1 ELSE 0 END) final_count,
      ROUND(AVG(CASE WHEN status IN ('final','verified','published') THEN rating END),2) final_avg,
      SUM(CASE WHEN status IN ('verified','published') THEN 1 ELSE 0 END) verified_count,
      ROUND(AVG(CASE WHEN status IN ('verified','published') THEN rating END),2) verified_avg,
      SUM(CASE WHEN status='published' THEN 1 ELSE 0 END) published_count,
      ROUND(AVG(CASE WHEN status='published' THEN rating END),2) published_avg,
      SUM(CASE WHEN status='published' AND rating=5 THEN 1 ELSE 0 END) published_five_star,
      SUM(CASE WHEN status='published' AND original_review_text IS NOT NULL THEN 1 ELSE 0 END) published_written,
      SUM(CASE WHEN status='published' AND source='google' THEN 1 ELSE 0 END) published_google,
      SUM(CASE WHEN status='published' AND source='hotplate' THEN 1 ELSE 0 END) published_hotplate
      FROM reviews`).first();
    const cookieRows = await env.OBA_DB.prepare(`SELECT l.cookie_id,
      SUM(CASE WHEN r.status='published' THEN 1 ELSE 0 END) public_count,
      ROUND(AVG(CASE WHEN r.status='published' THEN r.rating END),2) public_avg,
      SUM(CASE WHEN r.status IN ('verified','published') THEN 1 ELSE 0 END) verified_count,
      ROUND(AVG(CASE WHEN r.status IN ('verified','published') THEN r.rating END),2) verified_avg,
      SUM(CASE WHEN r.status IN ('final','verified','published') THEN 1 ELSE 0 END) final_count,
      ROUND(AVG(CASE WHEN r.status IN ('final','verified','published') THEN r.rating END),2) final_avg,
      MAX(CASE WHEN r.status IN ('final','verified','published') THEN r.review_date END) latest_review_date
      FROM review_cookie_links l JOIN reviews r ON r.review_id=l.review_id WHERE r.status!='trash' GROUP BY l.cookie_id ORDER BY l.cookie_id`).all();
    return json({ok:true,scopes,cookies:(cookieRows.results||[]).map(row=>({...row,cookie:REVIEW_COOKIE_CATALOG.find(c=>c.cookieId===row.cookie_id)||{cookieId:row.cookie_id,name:row.cookie_id,slug:''}}))});
  }

  if (url.pathname === '/crew/reviews/audit') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view_audit')) return json({ok:false,error:'You do not have permission to view Review audit history.'},403);
    const reviewId = cleanContactText(url.searchParams.get('reviewId'),20).toUpperCase();
    const rows = await env.OBA_DB.prepare(`SELECT a.*,trim(coalesce(u.first_name,'')||' '||coalesce(u.last_name,'')) actor_name,u.email actor_email FROM review_audit_events a LEFT JOIN crew_users u ON u.crew_user_id=a.performed_by_crew_user_id WHERE (?='' OR a.review_id=?) ORDER BY a.performed_at DESC,a.event_id DESC LIMIT 250`).bind(reviewId,reviewId).all();
    return json({ok:true,events:(rows.results||[]).map(row=>({...row,beforeData:reviewJson(row.before_data),afterData:reviewJson(row.after_data)}))});
  }

  if (url.pathname === '/crew/reviews') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view')) return json({ok:false,error:'You do not have permission to view Reviews.'},403);
    const status = String(url.searchParams.get('status')||'active').toLowerCase();
    if (status==='trash' && deny('reviews.trash_view')) return json({ok:false,error:'You do not have permission to view Trash.'},403);
    const baseWhere = status==='trash' ? `r.status='trash'` : status==='all' ? `r.status!='trash'` : REVIEW_STATUSES.has(status) ? `r.status=?` : `r.status!='trash'`;
    const where = baseWhere;
    const query = `SELECT r.*,
      trim(coalesce(i.first_name,'')||' '||coalesce(i.last_name,'')) imported_by_name,
      trim(coalesce(u.first_name,'')||' '||coalesce(u.last_name,'')) updated_by_name,
      trim(coalesce(f.first_name,'')||' '||coalesce(f.last_name,'')) finalized_by_name,
      trim(coalesce(v.first_name,'')||' '||coalesce(v.last_name,'')) verified_by_name,
      trim(coalesce(p.first_name,'')||' '||coalesce(p.last_name,'')) published_by_name,
      (SELECT json_group_array(cookie_id) FROM review_cookie_links l WHERE l.review_id=r.review_id) cookie_ids_json,
      NULL cookie_names_json
      FROM reviews r
      LEFT JOIN crew_users i ON i.crew_user_id=r.imported_by_crew_user_id
      LEFT JOIN crew_users u ON u.crew_user_id=r.updated_by_crew_user_id
      LEFT JOIN crew_users f ON f.crew_user_id=r.finalized_by_crew_user_id
      LEFT JOIN crew_users v ON v.crew_user_id=r.verified_by_crew_user_id
      LEFT JOIN crew_users p ON p.crew_user_id=r.published_by_crew_user_id
      WHERE ${where} ORDER BY CASE r.status WHEN 'final' THEN 1 WHEN 'verified' THEN 2 WHEN 'rough' THEN 3 WHEN 'published' THEN 4 ELSE 5 END,coalesce(r.queue_entered_at,r.updated_at) ASC,r.review_pk ASC LIMIT 500`;
    const result = status!=='active' && status!=='all' && status!=='trash' && REVIEW_STATUSES.has(status) ? await env.OBA_DB.prepare(query).bind(status).all() : await env.OBA_DB.prepare(query).all();
    const reviews=(result.results||[]).map(reviewRowToPublicShape).map(item=>({...item,cookieNames:item.cookieIds.map(id=>REVIEW_COOKIE_CATALOG.find(c=>c.cookieId===id)?.name||id)}));
    return json({ok:true,reviews,permissions,actor:{crewUserId:actorId,role:crewSession.role}});
  }

  if (url.pathname === '/crew/reviews/record') {
    if (request.method !== 'GET') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.view')) return json({ok:false,error:'You do not have permission to view Reviews.'},403);
    const reviewId=cleanContactText(url.searchParams.get('reviewId'),20).toUpperCase();
    const row=await loadReviewRecord(env,reviewId); if(!row) return json({ok:false,error:'Review not found.'},404);
    if(row.status==='trash' && deny('reviews.trash_view')) return json({ok:false,error:'Review not found.'},404);
    if(row.status!=='trash' && !reviewCanSeeRecord(crewSession,row)) return json({ok:false,error:'Review not found.'},404);
    const review=reviewRowToPublicShape(row); review.cookieNames=review.cookieIds.map(id=>REVIEW_COOKIE_CATALOG.find(c=>c.cookieId===id)?.name||id);
    return json({ok:true,review,canEdit:reviewCanEditActive(crewSession,permissions,row),canChangeAccess:reviewCanChangeAccess(crewSession,row),permissions});
  }

  if (url.pathname === '/crew/reviews/import') {
    if (request.method !== 'POST') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.import')) return json({ok:false,error:'You do not have permission to import Reviews.'},403);
    let body; try{body=await request.json()}catch{return json({ok:false,error:'Invalid request.'},400)}
    const input=normalizeReviewInput(body); const warnings=await reviewDuplicateWarnings(env,input);
    if(warnings.some(w=>w.severity==='error')) return json({ok:false,error:warnings[0].message,warnings},409);
    const possibleDuplicate=warnings.find(w=>w.code==='possible_duplicate');
    if(possibleDuplicate && body?.duplicateAcknowledged!==true) return json({ok:false,error:possibleDuplicate.message,code:'POSSIBLE_DUPLICATE',warnings},409);
    const sequence=await env.OBA_DB.prepare(`UPDATE review_sequences SET next_number=next_number+1 WHERE sequence_key='reviews' RETURNING next_number-1 AS review_number`).first();
    const reviewNumber=Number(sequence?.review_number);
    if(!Number.isInteger(reviewNumber)||reviewNumber<1) return json({ok:false,error:'Unable to allocate a Review ID.'},500);
    const reviewId=`REV-${String(reviewNumber).padStart(3,'0')}`;
    const accessScope=String(crewSession.role||'').toLowerCase()==='crew'?'shared':'private';
    await env.OBA_DB.prepare(`INSERT INTO reviews(review_id,reviewer_name,rating,review_type,original_review_text,review_date,source,source_url,status,featured_priority,internal_notes,access_scope,imported_by_crew_user_id,updated_by_crew_user_id) VALUES(?,?,?,?,?,?,?,?,'rough',?,?,?,?,?)`).bind(reviewId,input.reviewerName||null,input.rating,input.reviewType||null,input.originalReviewText,input.reviewDate||null,input.source||null,input.sourceUrl,input.featuredPriority,input.internalNotes,accessScope,actorId,actorId).run();
    await replaceReviewCookieLinks(env,reviewId,input.cookieIds,actorId);
    await replaceReviewImages(env,reviewId,input.imagePaths,actorId);
    await recordReviewAudit(env,{reviewId,action:'IMPORTED',actorId,toStatus:'rough',afterData:input});
    return json({ok:true,reviewId,status:'rough',warnings},201);
  }

  if (url.pathname === '/crew/reviews/access') {
    if (request.method !== 'POST') return json({ok:false,error:'Method Not Allowed'},405);
    let body; try{body=await request.json()}catch{return json({ok:false,error:'Invalid request.'},400)}
    const reviewId=cleanContactText(body?.reviewId,20).toUpperCase(), expectedVersion=Number(body?.recordVersion), note=cleanContactText(body?.note,1000), accessScope=String(body?.accessScope||'').toLowerCase();
    if(!['shared','private'].includes(accessScope)) return json({ok:false,error:'Choose Shared or Private Crew access.'},400);
    if(!note) return json({ok:false,error:'A note/reason is required when changing Crew access.'},400);
    const row=await loadReviewRecord(env,reviewId); if(!row||row.status==='trash') return json({ok:false,error:'Review not found.'},404);
    if(!reviewCanSeeRecord(crewSession,row)||!reviewCanChangeAccess(crewSession,row)) return json({ok:false,error:'You do not have permission to change Crew access for this review.'},403);
    if(Number(row.record_version)!==expectedVersion) return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW',currentVersion:Number(row.record_version)},409);
    if((row.access_scope||'shared')===accessScope) return json({ok:true,reviewId,accessScope,recordVersion:expectedVersion});
    const update=await env.OBA_DB.prepare(`UPDATE reviews SET access_scope=?,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP,record_version=record_version+1 WHERE review_id=? AND record_version=?`).bind(accessScope,actorId,reviewId,expectedVersion).run();
    if(Number(update.meta?.changes||0)!==1) return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW'},409);
    await recordReviewAudit(env,{reviewId,action:accessScope==='shared'?'ACCESS_SHARED':'ACCESS_PRIVATIZED',actorId,fromStatus:row.status,toStatus:row.status,beforeData:{accessScope:row.access_scope||'shared'},afterData:{accessScope},note});
    return json({ok:true,reviewId,accessScope,recordVersion:expectedVersion+1});
  }

  if (url.pathname === '/crew/reviews/save') {
    if (request.method !== 'POST') return json({ok:false,error:'Method Not Allowed'},405);
    let body; try{body=await request.json()}catch{return json({ok:false,error:'Invalid request.'},400)}
    const reviewId=cleanContactText(body?.reviewId,20).toUpperCase(), expectedVersion=Number(body?.recordVersion), note=cleanContactText(body?.note,1000);
    const row=await loadReviewRecord(env,reviewId); if(!row) return json({ok:false,error:'Review not found.'},404);
    if(!reviewCanEditActive(crewSession,permissions,row)) return json({ok:false,error:'You do not have edit authority for this review.'},403);
    if(Number(row.record_version)!==expectedVersion) return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW',currentVersion:Number(row.record_version)},409);
    if(!note) return json({ok:false,error:'A change note is required when updating a review.'},400);
    const input=normalizeReviewInput(body); const finalErrors=row.status==='rough'?[]:validateReviewForFinal(input); if(finalErrors.length) return json({ok:false,error:finalErrors[0],errors:finalErrors},400);
    const warnings=await reviewDuplicateWarnings(env,input,reviewId); if(warnings.some(w=>w.severity==='error')) return json({ok:false,error:warnings[0].message,warnings},409);
    const before=reviewRowToPublicShape(row); const sourceChanged=['reviewerName','rating','reviewType','originalReviewText','reviewDate','source','sourceUrl'].some(key=>String(before[key]??'')!==String(input[key]??''));
    const currentLinks=before.cookieIds.slice().sort(); const nextLinks=input.cookieIds.slice().sort(); const linksChanged=JSON.stringify(currentLinks)!==JSON.stringify(nextLinks);
    const currentImages=(before.imagePaths||[]); const nextImages=input.imagePaths; const imagesChanged=JSON.stringify(currentImages)!==JSON.stringify(nextImages);
    let nextStatus=row.status;
    if((row.status==='verified'||row.status==='published')&&(sourceChanged||linksChanged||imagesChanged)) nextStatus='final';
    const result=await env.OBA_DB.prepare(`UPDATE reviews SET reviewer_name=?,rating=?,review_type=?,original_review_text=?,review_date=?,source=?,source_url=?,featured_priority=?,internal_notes=?,status=?,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP,record_version=record_version+1,verified_by_crew_user_id=CASE WHEN ?='final' AND status IN('verified','published') THEN NULL ELSE verified_by_crew_user_id END,verified_at=CASE WHEN ?='final' AND status IN('verified','published') THEN NULL ELSE verified_at END,published_by_crew_user_id=CASE WHEN ?='final' AND status='published' THEN NULL ELSE published_by_crew_user_id END,published_at=CASE WHEN ?='final' AND status='published' THEN NULL ELSE published_at END WHERE review_id=? AND record_version=?`).bind(input.reviewerName||null,input.rating,input.reviewType||null,input.originalReviewText,input.reviewDate||null,input.source||null,input.sourceUrl,input.featuredPriority,input.internalNotes,nextStatus,actorId,nextStatus,nextStatus,nextStatus,nextStatus,reviewId,expectedVersion).run();
    if(Number(result.meta?.changes||0)!==1) return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW'},409);
    await replaceReviewCookieLinks(env,reviewId,input.cookieIds,actorId);
    await replaceReviewImages(env,reviewId,input.imagePaths,actorId);
    const action=row.status==='rough'?'ROUGH_SAVED':row.status==='final'?'FINAL_EDITED':row.status==='verified'?'VERIFIED_EDITED':'PUBLISHED_EDITED';
    await recordReviewAudit(env,{reviewId,action,actorId,fromStatus:row.status,toStatus:nextStatus,beforeData:before,afterData:input,note:note||null});
    if(nextStatus==='final' && row.status!==nextStatus) await recordReviewAudit(env,{reviewId,action:'VERIFICATION_INVALIDATED',actorId,fromStatus:row.status,toStatus:'final',note:'Source-of-truth fields, cookie associations, or review photos changed; re-verification is required.'});
    return json({ok:true,reviewId,status:nextStatus,recordVersion:expectedVersion+1,warnings,reverificationRequired:nextStatus==='final'&&row.status!==nextStatus});
  }

  if (url.pathname === '/crew/reviews/action') {
    if (request.method !== 'POST') return json({ok:false,error:'Method Not Allowed'},405);
    let body; try{body=await request.json()}catch{return json({ok:false,error:'Invalid request.'},400)}
    const reviewId=cleanContactText(body?.reviewId,20).toUpperCase(), action=String(body?.action||'').toLowerCase(), expectedVersion=Number(body?.recordVersion), note=cleanContactText(body?.note,1000);
    const row=await loadReviewRecord(env,reviewId); if(!row) return json({ok:false,error:'Review not found.'},404);
    if(Number(row.record_version)!==expectedVersion) return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW',currentVersion:Number(row.record_version)},409);
    let toStatus=null,auditAction='',requiredPermission=null,noteRequired=false;
    if(action==='finalize'&&row.status==='rough'){toStatus='final';auditAction='FINALIZED';requiredPermission='reviews.finalize'}
    else if(action==='return'&&row.status==='final'){toStatus='rough';auditAction='RETURNED_TO_ROUGH';requiredPermission='reviews.edit_final';noteRequired=true}
    else if(action==='verify'&&row.status==='final'){toStatus='verified';auditAction='VERIFIED';requiredPermission='reviews.verify';noteRequired=true}
    else if(action==='revoke_verification'&&row.status==='verified'){toStatus='final';auditAction='VERIFICATION_REVOKED';requiredPermission='reviews.edit_verified';noteRequired=true}
    else if(action==='publish'&&row.status==='verified'){toStatus='published';auditAction='PUBLISHED';requiredPermission='reviews.publish'}
    else if(action==='unpublish'&&row.status==='published'){toStatus='verified';auditAction='UNPUBLISHED';requiredPermission='reviews.unpublish';noteRequired=true}
    else if(action==='trash'&&row.status!=='trash'){toStatus='trash';auditAction='MOVED_TO_TRASH';noteRequired=true}
    else if(action==='restore'&&row.status==='trash'){toStatus='rough';auditAction='RESTORED';requiredPermission='reviews.trash_restore';noteRequired=true}
    else return json({ok:false,error:'That workflow action is not valid for this review.'},409);
    if(requiredPermission && deny(requiredPermission)) return json({ok:false,error:'You do not have permission to perform this action.'},403);
    if((action==='trash'||action==='finalize') && !reviewCanEditActive(crewSession,permissions,row)) return json({ok:false,error:action==='trash'?'You can only move reviews to Trash when you currently have edit authority over them.':'You can only finalize a Rough review you currently have edit authority over.'},403);
    if(noteRequired&&!note) return json({ok:false,error:'A note/reason is required for this action.'},400);
    if(action==='finalize'){const input=normalizeReviewInput({reviewerName:row.reviewer_name,rating:row.rating,reviewType:row.review_type,originalReviewText:row.original_review_text,reviewDate:row.review_date,source:row.source,sourceUrl:row.source_url,featuredPriority:row.featured_priority,internalNotes:row.internal_notes,cookieIds:reviewJson(row.cookie_ids_json,[])});const errors=validateReviewForFinal(input);if(errors.length)return json({ok:false,error:errors[0],errors},400)}
    const metadataSets=[];
    const metadataBinds=[];
    if(action==='finalize'){metadataSets.push('finalized_by_crew_user_id=?','finalized_at=CURRENT_TIMESTAMP','queue_entered_at=CURRENT_TIMESTAMP');metadataBinds.push(actorId)}
    if(action==='return'){metadataSets.push('finalized_by_crew_user_id=NULL','finalized_at=NULL','queue_entered_at=NULL','returned_by_crew_user_id=?','returned_at=CURRENT_TIMESTAMP');metadataBinds.push(actorId)}
    if(action==='verify'){metadataSets.push('verified_by_crew_user_id=?','verified_at=CURRENT_TIMESTAMP','queue_entered_at=CURRENT_TIMESTAMP');metadataBinds.push(actorId)}
    if(action==='revoke_verification'){metadataSets.push('verified_by_crew_user_id=NULL','verified_at=NULL','queue_entered_at=CURRENT_TIMESTAMP');}
    if(action==='publish'){metadataSets.push('published_by_crew_user_id=?','published_at=CURRENT_TIMESTAMP','queue_entered_at=NULL');metadataBinds.push(actorId)}
    if(action==='unpublish'){metadataSets.push('published_by_crew_user_id=NULL','published_at=NULL','unpublished_by_crew_user_id=?','unpublished_at=CURRENT_TIMESTAMP','queue_entered_at=CURRENT_TIMESTAMP');metadataBinds.push(actorId)}
    if(action==='trash'){metadataSets.push('trashed_by_crew_user_id=?','trashed_at=CURRENT_TIMESTAMP','trash_reason=?','queue_entered_at=NULL');metadataBinds.push(actorId,note)}
    if(action==='restore'){metadataSets.push('trashed_by_crew_user_id=NULL','trashed_at=NULL','trash_reason=NULL','finalized_by_crew_user_id=NULL','finalized_at=NULL','verified_by_crew_user_id=NULL','verified_at=NULL','published_by_crew_user_id=NULL','published_at=NULL','queue_entered_at=NULL');}
    const updateSql=`UPDATE reviews SET status=?,updated_by_crew_user_id=?,updated_at=CURRENT_TIMESTAMP,record_version=record_version+1${metadataSets.length?','+metadataSets.join(','):''} WHERE review_id=? AND record_version=?`;
    const update=await env.OBA_DB.prepare(updateSql).bind(toStatus,actorId,...metadataBinds,reviewId,expectedVersion).run();
    if(Number(update.meta?.changes||0)!==1)return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW'},409);
    await recordReviewAudit(env,{reviewId,action:auditAction,actorId,fromStatus:row.status,toStatus,beforeData:{status:row.status,recordVersion:expectedVersion},afterData:{status:toStatus,recordVersion:expectedVersion+1},note:note||null});
    return json({ok:true,reviewId,status:toStatus,recordVersion:expectedVersion+1});
  }

  if (url.pathname === '/crew/reviews/permanent-delete') {
    if (request.method !== 'POST') return json({ok:false,error:'Method Not Allowed'},405);
    if (deny('reviews.permanent_delete')) return json({ok:false,error:'You do not have permission to permanently delete Reviews.'},403);
    let body;try{body=await request.json()}catch{return json({ok:false,error:'Invalid request.'},400)}
    const reviewId=cleanContactText(body?.reviewId,20).toUpperCase(),note=cleanContactText(body?.note,1000),expectedVersion=Number(body?.recordVersion);
    if(!note)return json({ok:false,error:'A deletion reason is required.'},400);
    const row=await loadReviewRecord(env,reviewId);if(!row||row.status!=='trash')return json({ok:false,error:'Trashed review not found.'},404);
    if(Number(row.record_version)!==expectedVersion)return json({ok:false,error:'This review changed while you were working on it.',code:'STALE_REVIEW'},409);
    await env.OBA_DB.batch([
      env.OBA_DB.prepare(`INSERT INTO review_tombstones(review_id,deleted_by_crew_user_id,deletion_reason,prior_status) VALUES(?,?,?,'trash')`).bind(reviewId,actorId,note),
      env.OBA_DB.prepare(`INSERT INTO review_audit_events(review_id,action,performed_by_crew_user_id,from_status,to_status,before_data,note) VALUES(?,'PERMANENTLY_DELETED',?,'trash',NULL,?,?)`).bind(reviewId,actorId,JSON.stringify({recordVersion:expectedVersion}),note),
      env.OBA_DB.prepare(`DELETE FROM reviews WHERE review_id=? AND record_version=? AND status='trash'`).bind(reviewId,expectedVersion)
    ]);
    return json({ok:true,reviewId,permanentlyDeleted:true});
  }

  return json({ok:false,error:'Not Found'},404);
}

if (url.pathname === '/inventory/baked') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE CREW PERMISSION
  ========================================== */

  const permissionDenied =
    await requireCrewPermission(
      env,
      crewSession,
      'inventory.add_baked'
    );

  if (permissionDenied) {
    return permissionDenied;
  }


  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     BAKED INVENTORY VALIDATION
  ========================================== */

  const inventoryItemId =
    Number(body.inventoryItemId);

  const locationId =
    typeof body.locationId === 'string'
      ? body.locationId.trim()
      : '';

  const quantity =
    Number(body.quantity);

  const reason =
    typeof body.reason === 'string'
      ? body.reason.trim().slice(0, 500)
      : null;


  if (
    !Number.isInteger(inventoryItemId) ||
    inventoryItemId < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid inventory item ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (!locationId) {
    return Response.json(
      {
        ok: false,
        error:
          'An inventory location is required.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (
    !Number.isInteger(quantity) ||
    quantity < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Baked quantity must be a positive whole number.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /* =========================================
       LOAD INVENTORY ITEM
    ========================================== */

    const inventoryItem =
      await env.OBA_DB
        .prepare(`
          SELECT
            inventory_item_id,
            drop_id,
            product_id,
            product_name,
            quantity_total,
            quantity_sold,
            status

          FROM inventory_items

          WHERE
            inventory_item_id = ?

          LIMIT 1
        `)
        .bind(inventoryItemId)
        .first();


    if (inventoryItem) {
      const targetDrop = await env.OBA_DB.prepare('SELECT status FROM inventory_drops WHERE drop_id = ?').bind(inventoryItem.drop_id).first();
      if (!targetDrop || !['draft','active'].includes(targetDrop.status) || (body.dropId !== undefined && body.dropId !== inventoryItem.drop_id)) {
        return Response.json({ok:false,error:'Inventory drop mismatch or unavailable drop.'},{status:409,headers:corsHeaders});
      }
    }
    if (!inventoryItem) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory item was not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    if (inventoryItem.status !== 'active') {
      return Response.json(
        {
          ok: false,
          error:
            'Baked inventory can only be added to an active inventory item.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       LOAD DESTINATION LOCATION
    ========================================== */

    const location =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            status

          FROM inventory_locations

          WHERE
            location_id = ?

          LIMIT 1
        `)
        .bind(locationId)
        .first();


    if (!location) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory location was not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    if (location.status !== 'active') {
      return Response.json(
        {
          ok: false,
          error:
            'Baked inventory can only be added to an active location.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       ATOMIC BAKED INVENTORY ADDITION
    ========================================== */

    const bakedStatements = [];


    /*
     * 1. Increase the master physical inventory.
     *
     * quantity_total represents:
     *
     * current physical inventory
     * + inventory already sold.
     *
     * Newly baked cookies therefore increase
     * quantity_total.
     */
    bakedStatements.push(
      env.OBA_DB
        .prepare(`
          UPDATE inventory_items

          SET
            quantity_total =
              quantity_total + ?,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE
            inventory_item_id = ?
            AND status = 'active'
        `)
        .bind(
          quantity,
          inventoryItemId
        )
    );


    /*
     * 2. Add the newly baked physical cookies
     *    to the selected location.
     *
     * If this cookie has never had inventory
     * at the location, create the allocation.
     */
    bakedStatements.push(
      env.OBA_DB
        .prepare(`
          INSERT INTO inventory_allocations (
            inventory_item_id,
            location_id,
            quantity_allocated,
            status
          )

          VALUES (?, ?, ?, 'active')

          ON CONFLICT (
            inventory_item_id,
            location_id
          )

          DO UPDATE SET
            quantity_allocated =
              quantity_allocated +
              excluded.quantity_allocated,

            status = 'active',

            updated_at =
              CURRENT_TIMESTAMP
        `)
        .bind(
          inventoryItemId,
          locationId,
          quantity
        )
    );


    /*
     * 3. Record the production event in the
     *    permanent inventory movement ledger.
     *
     * Newly baked inventory enters the system:
     *
     * Outside -> Location
     */
    bakedStatements.push(
      env.OBA_DB
        .prepare(`
          INSERT INTO inventory_movements (
            inventory_item_id,
            movement_type,
            from_location_id,
            to_location_id,
            quantity,
            reason,
            reference_type,
            reference_id,
            created_by
          )

          VALUES (
            ?,
            'baked',
            NULL,
            ?,
            ?,
            ?,
            'crew_inventory_baked',
            NULL,
            NULL
          )
        `)
        .bind(
          inventoryItemId,
          locationId,
          quantity,
          reason || null
        )
    );


    try {
      await env.OBA_DB.batch(
        bakedStatements
      );
    } catch (bakedError) {

      console.warn(
        'Baked inventory could not be added.',
        {
          inventoryItemId,
          locationId,
          quantity,

          error:
            bakedError instanceof Error
              ? bakedError.message
              : String(bakedError)
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Baked inventory could not be added.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY BAKED INVENTORY
    ========================================== */

    const updatedInventory =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,

            a.location_id,
            a.quantity_allocated

          FROM inventory_items AS i

          INNER JOIN inventory_allocations AS a
            ON a.inventory_item_id =
               i.inventory_item_id

          WHERE
            i.inventory_item_id = ?
            AND a.location_id = ?

          LIMIT 1
        `)
        .bind(
          inventoryItemId,
          locationId
        )
        .first();


    if (!updatedInventory) {
      console.error(
        'CRITICAL: Baked inventory addition completed but verification failed.',
        {
          inventoryItemId,
          locationId,
          quantity
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Baked inventory was added but could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        baked: {
          inventoryItemId,

          productId:
            updatedInventory.product_id,

          productName:
            updatedInventory.product_name,

          quantity,

          location: {
            locationId:
              location.location_id,

            name:
              location.name
          },

          reason:
            reason || null
        },

        inventory: {
          total:
            Number(
              updatedInventory.quantity_total
            ),

          sold:
            Number(
              updatedInventory.quantity_sold
            ),

          locationQuantity:
            Number(
              updatedInventory.quantity_allocated
            )
        }
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );


  } catch (error) {

    console.error(
      'Add baked inventory error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to add baked inventory.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   INVENTORY ADJUSTMENT
========================================== */

if (url.pathname === '/inventory/adjust') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE CREW PERMISSION
  ========================================== */

  const permissionDenied =
    await requireCrewPermission(
      env,
      crewSession,
      'inventory.adjust'
    );

  if (permissionDenied) {
    return permissionDenied;
  }


  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     ADJUSTMENT VALIDATION
  ========================================== */

  const inventoryItemId =
    Number(body.inventoryItemId);

  const locationId =
    typeof body.locationId === 'string'
      ? body.locationId.trim()
      : '';

  const adjustmentType =
    typeof body.adjustmentType === 'string'
      ? body.adjustmentType.trim()
      : '';

  const quantity =
    Number(body.quantity);

  const reason =
    typeof body.reason === 'string'
      ? body.reason.trim().slice(0, 500)
      : '';


  if (
    !Number.isInteger(inventoryItemId) ||
    inventoryItemId < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid inventory item ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (!locationId) {
    return Response.json(
      {
        ok: false,
        error:
          'An inventory location is required.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (
    adjustmentType !== 'waste' &&
    adjustmentType !== 'correction_add' &&
    adjustmentType !== 'correction_remove'
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Adjustment type must be waste, correction_add, or correction_remove.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (
    !Number.isInteger(quantity) ||
    quantity < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Adjustment quantity must be a positive whole number.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (!reason) {
    return Response.json(
      {
        ok: false,
        error:
          'A reason is required for inventory adjustments.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /* =========================================
       LOAD INVENTORY ITEM
    ========================================== */

    const inventoryItem =
      await env.OBA_DB
        .prepare(`
          SELECT
            inventory_item_id,
            drop_id,
            product_id,
            product_name,
            quantity_total,
            quantity_sold,
            status

          FROM inventory_items

          WHERE
            inventory_item_id = ?

          LIMIT 1
        `)
        .bind(inventoryItemId)
        .first();


    if (inventoryItem) {
      const targetDrop = await env.OBA_DB.prepare('SELECT status FROM inventory_drops WHERE drop_id = ?').bind(inventoryItem.drop_id).first();
      if (!targetDrop || !['draft','active'].includes(targetDrop.status) || (body.dropId !== undefined && body.dropId !== inventoryItem.drop_id)) {
        return Response.json({ok:false,error:'Inventory drop mismatch or unavailable drop.'},{status:409,headers:corsHeaders});
      }
    }
    if (!inventoryItem) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory item was not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    if (inventoryItem.status !== 'active') {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory adjustments can only be made to an active inventory item.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       LOAD INVENTORY LOCATION
    ========================================== */

    const location =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            status

          FROM inventory_locations

          WHERE
            location_id = ?

          LIMIT 1
        `)
        .bind(locationId)
        .first();


    if (!location) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory location was not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    if (location.status !== 'active') {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory can only be adjusted at an active location.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       LOAD CURRENT LOCATION INVENTORY
    ========================================== */

    const allocation =
      await env.OBA_DB
        .prepare(`
          SELECT
            allocation_id,
            quantity_allocated,
            status

          FROM inventory_allocations

          WHERE
            inventory_item_id = ?
            AND location_id = ?

          LIMIT 1
        `)
        .bind(
          inventoryItemId,
          locationId
        )
        .first();


    const currentLocationQuantity =
      allocation &&
      allocation.status === 'active'
        ? Number(allocation.quantity_allocated)
        : 0;


    /*
     * Waste and correction_remove both remove
     * physical cookies from a location.
     *
     * They cannot remove more cookies than are
     * physically recorded there.
     */
    if (
      (
        adjustmentType === 'waste' ||
        adjustmentType === 'correction_remove'
      ) &&
      currentLocationQuantity < quantity
    ) {
      return Response.json(
        {
          ok: false,
          error:
            'The selected location does not have enough inventory for this adjustment.',
          available:
            Math.max(
              0,
              currentLocationQuantity
            )
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       PREPARE ATOMIC ADJUSTMENT
    ========================================== */

    const adjustmentStatements = [];

    const removesInventory =
      adjustmentType === 'waste' ||
      adjustmentType === 'correction_remove';

    const addsInventory =
      adjustmentType === 'correction_add';


    /*
     * REMOVAL
     *
     * Waste and negative corrections remove a
     * physical cookie from the system.
     *
     * Therefore:
     *
     * location allocation decreases
     * AND
     * master quantity_total decreases.
     *
     * IMPORTANT:
     * allocation must decrease FIRST so the
     * master reconciliation trigger remains valid.
     */
    if (removesInventory) {

      adjustmentStatements.push(
        env.OBA_DB
          .prepare(`
            UPDATE inventory_allocations

            SET
              quantity_allocated =
                quantity_allocated - ?,

              updated_at =
                CURRENT_TIMESTAMP

            WHERE
              inventory_item_id = ?
              AND location_id = ?
              AND status = 'active'
              AND quantity_allocated >= ?
          `)
          .bind(
            quantity,
            inventoryItemId,
            locationId,
            quantity
          )
      );


      adjustmentStatements.push(
        env.OBA_DB
          .prepare(`
            UPDATE inventory_items

            SET
              quantity_total =
                quantity_total - ?,

              updated_at =
                CURRENT_TIMESTAMP

            WHERE
              inventory_item_id = ?
              AND status = 'active'
              AND quantity_total - quantity_sold >= ?
          `)
          .bind(
            quantity,
            inventoryItemId,
            quantity
          )
      );
    }


    /*
     * POSITIVE CORRECTION
     *
     * A positive count correction means physical
     * inventory exists that was not represented
     * in the system.
     *
     * Therefore:
     *
     * master quantity_total increases FIRST
     * AND
     * location allocation increases second.
     *
     * This order is required by the allocation
     * reconciliation trigger.
     */
    if (addsInventory) {

      adjustmentStatements.push(
        env.OBA_DB
          .prepare(`
            UPDATE inventory_items

            SET
              quantity_total =
                quantity_total + ?,

              updated_at =
                CURRENT_TIMESTAMP

            WHERE
              inventory_item_id = ?
              AND status = 'active'
          `)
          .bind(
            quantity,
            inventoryItemId
          )
      );


      adjustmentStatements.push(
        env.OBA_DB
          .prepare(`
            INSERT INTO inventory_allocations (
              inventory_item_id,
              location_id,
              quantity_allocated,
              status
            )

            VALUES (?, ?, ?, 'active')

            ON CONFLICT (
              inventory_item_id,
              location_id
            )

            DO UPDATE SET
              quantity_allocated =
                quantity_allocated +
                excluded.quantity_allocated,

              status = 'active',

              updated_at =
                CURRENT_TIMESTAMP
          `)
          .bind(
            inventoryItemId,
            locationId,
            quantity
          )
      );
    }


    /* =========================================
       RECORD MOVEMENT
    ========================================== */

    /*
     * Waste:
     * Location -> Outside
     *
     * Positive correction:
     * Outside -> Location
     *
     * Negative correction:
     * Location -> Outside
     */

    const movementType =
      adjustmentType === 'waste'
        ? 'waste'
        : 'correction';

    const fromLocationId =
      removesInventory
        ? locationId
        : null;

    const toLocationId =
      addsInventory
        ? locationId
        : null;


    adjustmentStatements.push(
      env.OBA_DB
        .prepare(`
          INSERT INTO inventory_movements (
            inventory_item_id,
            movement_type,
            from_location_id,
            to_location_id,
            quantity,
            reason,
            reference_type,
            reference_id,
            created_by
          )

          VALUES (
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            'crew_inventory_adjustment',
            NULL,
            NULL
          )
        `)
        .bind(
          inventoryItemId,
          movementType,
          fromLocationId,
          toLocationId,
          quantity,
          reason
        )
    );


    /* =========================================
       EXECUTE ATOMIC ADJUSTMENT
    ========================================== */

    try {
      await env.OBA_DB.batch(
        adjustmentStatements
      );
    } catch (adjustmentError) {

      console.warn(
        'Inventory adjustment could not be completed.',
        {
          inventoryItemId,
          locationId,
          adjustmentType,
          quantity,

          error:
            adjustmentError instanceof Error
              ? adjustmentError.message
              : String(adjustmentError)
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Inventory adjustment could not be completed.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY ADJUSTMENT
    ========================================== */

    const updatedInventory =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,

            COALESCE(
              a.quantity_allocated,
              0
            ) AS location_quantity

          FROM inventory_items AS i

          LEFT JOIN inventory_allocations AS a
            ON a.inventory_item_id =
               i.inventory_item_id
            AND a.location_id = ?

          WHERE
            i.inventory_item_id = ?

          LIMIT 1
        `)
        .bind(
          locationId,
          inventoryItemId
        )
        .first();


    if (!updatedInventory) {
      console.error(
        'CRITICAL: Inventory adjustment completed but verification failed.',
        {
          inventoryItemId,
          locationId,
          adjustmentType,
          quantity
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Inventory adjustment completed but could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        adjustment: {
          inventoryItemId,

          productId:
            updatedInventory.product_id,

          productName:
            updatedInventory.product_name,

          adjustmentType,

          quantity,

          location: {
            locationId:
              location.location_id,

            name:
              location.name
          },

          reason
        },

        inventory: {
          total:
            Number(
              updatedInventory.quantity_total
            ),

          sold:
            Number(
              updatedInventory.quantity_sold
            ),

          locationQuantity:
            Number(
              updatedInventory.location_quantity
            )
        }
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );


  } catch (error) {

    console.error(
      'Inventory adjustment error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to adjust inventory.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   INVENTORY LOCATION
========================================== */

if (url.pathname === '/inventory/location') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE CREW PERMISSION
  ========================================== */

  const permissionDenied =
    await requireCrewPermission(
      env,
      crewSession,
      'inventory.locations'
    );

  if (permissionDenied) {
    return permissionDenied;
  }


  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     LOCATION VALIDATION
  ========================================== */

  const name =
    typeof body.name === 'string'
      ? body.name.trim().slice(0, 150)
      : '';

  const eventId =
    typeof body.eventId === 'string'
      ? body.eventId.trim().slice(0, 150)
      : '';


  if (!name) {
    return Response.json(
      {
        ok: false,
        error:
          'Event location name is required.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (!eventId) {
    return Response.json(
      {
        ok: false,
        error:
          'Event ID is required.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /*
   * Generate the inventory location ID from
   * the event ID.
   *
   * Example:
   *
   * eventId:
   * hillcrest-market-2026-10-02
   *
   * locationId:
   * event-hillcrest-market-2026-10-02
   */
  const normalizedEventId =
    eventId
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');


  if (!normalizedEventId) {
    return Response.json(
      {
        ok: false,
        error:
          'Event ID must contain letters or numbers.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  const locationId =
    `event-${normalizedEventId}`;


  try {

    /* =========================================
       PREVENT DUPLICATE EVENT LOCATIONS
    ========================================== */

    const existingLocation =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            event_id,
            status

          FROM inventory_locations

          WHERE
            location_id = ?
            OR event_id = ?

          LIMIT 1
        `)
        .bind(
          locationId,
          eventId
        )
        .first();


    if (existingLocation) {
      return Response.json(
        {
          ok: false,
          error:
            'An inventory location already exists for this event.',

          existingLocation: {
            locationId:
              existingLocation.location_id,

            name:
              existingLocation.name,

            locationType:
              existingLocation.location_type,

            eventId:
              existingLocation.event_id,

            status:
              existingLocation.status
          }
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       CREATE EVENT LOCATION
    ========================================== */

    await env.OBA_DB
      .prepare(`
        INSERT INTO inventory_locations (
          location_id,
          name,
          location_type,
          status,
          event_id
        )

        VALUES (
          ?,
          ?,
          'event',
          'active',
          ?
        )
      `)
      .bind(
        locationId,
        name,
        eventId
      )
      .run();


    /* =========================================
       VERIFY EVENT LOCATION
    ========================================== */

    const createdLocation =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            event_id,
            status,
            created_at,
            updated_at

          FROM inventory_locations

          WHERE
            location_id = ?

          LIMIT 1
        `)
        .bind(locationId)
        .first();


    if (!createdLocation) {
      console.error(
        'CRITICAL: Event inventory location was inserted but could not be verified.',
        {
          locationId,
          eventId,
          name
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Event inventory location was created but could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        location: {
          locationId:
            createdLocation.location_id,

          name:
            createdLocation.name,

          locationType:
            createdLocation.location_type,

          eventId:
            createdLocation.event_id,

          status:
            createdLocation.status,

          createdAt:
            createdLocation.created_at,

          updatedAt:
            createdLocation.updated_at
        }
      },
      {
        status: 201,
        headers: corsHeaders
      }
    );


  } catch (error) {

    console.error(
      'Inventory location creation error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to create event inventory location.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   INVENTORY TRANSFER
========================================== */

if (url.pathname === '/inventory/transfer') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  /* =========================================
     REQUIRE ACTIVE CREW SESSION
  ========================================== */

  const crewSession =
    await getCrewSession(
      request,
      env
    );

  if (!crewSession) {
    return Response.json(
      {
        ok: false,
        authenticated: false,
        error: 'Crew authentication required.'
      },
      {
        status: 401,
        headers: {
          ...corsHeaders,
          'Cache-Control': 'no-store'
        }
      }
    );
  }


  /* =========================================
     REQUIRE CREW PERMISSION
  ========================================== */

  const permissionDenied =
    await requireCrewPermission(
      env,
      crewSession,
      'inventory.transfer'
    );

  if (permissionDenied) {
    return permissionDenied;
  }


  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     TRANSFER VALIDATION
  ========================================== */

  const inventoryItemId =
    Number(body.inventoryItemId);

  const fromLocationId =
    typeof body.fromLocationId === 'string'
      ? body.fromLocationId.trim()
      : '';

  const toLocationId =
    typeof body.toLocationId === 'string'
      ? body.toLocationId.trim()
      : '';

  const quantity =
    Number(body.quantity);

  const reason =
    typeof body.reason === 'string'
      ? body.reason.trim().slice(0, 500)
      : null;


  if (
    !Number.isInteger(inventoryItemId) ||
    inventoryItemId < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid inventory item ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (
    !fromLocationId ||
    !toLocationId
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Both inventory locations are required.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (fromLocationId === toLocationId) {
    return Response.json(
      {
        ok: false,
        error:
          'Inventory must be transferred to a different location.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  if (
    !Number.isInteger(quantity) ||
    quantity < 1
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Transfer quantity must be a positive whole number.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /* =========================================
       LOAD INVENTORY ITEM
    ========================================== */

    const inventoryItem =
      await env.OBA_DB
        .prepare(`
          SELECT
            inventory_item_id,
            drop_id,
            product_id,
            product_name,
            status

          FROM inventory_items

          WHERE
            inventory_item_id = ?

          LIMIT 1
        `)
        .bind(inventoryItemId)
        .first();


    if (inventoryItem) {
      const targetDrop = await env.OBA_DB.prepare('SELECT status FROM inventory_drops WHERE drop_id = ?').bind(inventoryItem.drop_id).first();
      if (!targetDrop || !['draft','active'].includes(targetDrop.status) || (body.dropId !== undefined && body.dropId !== inventoryItem.drop_id)) {
        return Response.json({ok:false,error:'Inventory drop mismatch or unavailable drop.'},{status:409,headers:corsHeaders});
      }
    }
    if (!inventoryItem) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory item was not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       LOAD SOURCE + DESTINATION LOCATIONS
    ========================================== */

    const locationsResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            location_id,
            name,
            location_type,
            status

          FROM inventory_locations

          WHERE
            location_id IN (?, ?)
        `)
        .bind(
          fromLocationId,
          toLocationId
        )
        .all();

    const locations =
      locationsResult.results ?? [];

    const fromLocation =
      locations.find(
        location =>
          location.location_id ===
          fromLocationId
      );

    const toLocation =
      locations.find(
        location =>
          location.location_id ===
          toLocationId
      );


    if (
      !fromLocation ||
      !toLocation
    ) {
      return Response.json(
        {
          ok: false,
          error:
            'One or more inventory locations were not found.'
        },
        {
          status: 404,
          headers: corsHeaders
        }
      );
    }


    if (
      fromLocation.status !== 'active' ||
      toLocation.status !== 'active'
    ) {
      return Response.json(
        {
          ok: false,
          error:
            'Inventory can only be transferred between active locations.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       LOAD SOURCE ALLOCATION
    ========================================== */

    const sourceAllocation =
      await env.OBA_DB
        .prepare(`
          SELECT
            allocation_id,
            inventory_item_id,
            location_id,
            quantity_allocated,
            status

          FROM inventory_allocations

          WHERE
            inventory_item_id = ?
            AND location_id = ?

          LIMIT 1
        `)
        .bind(
          inventoryItemId,
          fromLocationId
        )
        .first();


    if (
      !sourceAllocation ||
      sourceAllocation.status !== 'active'
    ) {
      return Response.json(
        {
          ok: false,
          error:
            'The source location does not have active inventory for this cookie.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    const sourceQuantity =
      Number(
        sourceAllocation.quantity_allocated
      );


    if (
      !Number.isInteger(sourceQuantity) ||
      sourceQuantity < quantity
    ) {
      return Response.json(
        {
          ok: false,
          error:
            'The source location does not have enough inventory for this transfer.',
          available:
            Number.isInteger(sourceQuantity)
              ? Math.max(0, sourceQuantity)
              : 0
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       ATOMIC INVENTORY TRANSFER
    ========================================== */

    const transferStatements = [];


    /*
     * 1. Remove physical inventory from
     *    the source location.
     */
    transferStatements.push(
      env.OBA_DB
        .prepare(`
          UPDATE inventory_allocations

          SET
            quantity_allocated =
              quantity_allocated - ?,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE
            inventory_item_id = ?
            AND location_id = ?
            AND status = 'active'
            AND quantity_allocated >= ?
        `)
        .bind(
          quantity,
          inventoryItemId,
          fromLocationId,
          quantity
        )
    );


    /*
     * 2. Add the same physical inventory
     *    to the destination location.
     *
     *    If this cookie has never been assigned
     *    there before, create its allocation row.
     */
    transferStatements.push(
      env.OBA_DB
        .prepare(`
          INSERT INTO inventory_allocations (
            inventory_item_id,
            location_id,
            quantity_allocated,
            status
          )

          VALUES (?, ?, ?, 'active')

          ON CONFLICT (
            inventory_item_id,
            location_id
          )

          DO UPDATE SET
            quantity_allocated =
              quantity_allocated +
              excluded.quantity_allocated,

            status = 'active',

            updated_at =
              CURRENT_TIMESTAMP
        `)
        .bind(
          inventoryItemId,
          toLocationId,
          quantity
        )
    );


    /*
     * 3. Record the physical movement in
     *    the permanent inventory ledger.
     */
    transferStatements.push(
      env.OBA_DB
        .prepare(`
          INSERT INTO inventory_movements (
            inventory_item_id,
            movement_type,
            from_location_id,
            to_location_id,
            quantity,
            reason,
            reference_type,
            reference_id,
            created_by
          )

          VALUES (
            ?,
            'transfer',
            ?,
            ?,
            ?,
            ?,
            'crew_inventory_transfer',
            NULL,
            NULL
          )
        `)
        .bind(
          inventoryItemId,
          fromLocationId,
          toLocationId,
          quantity,
          reason || null
        )
    );


    try {
      await env.OBA_DB.batch(
        transferStatements
      );
    } catch (transferError) {

      console.warn(
        'Inventory transfer could not be completed.',
        {
          inventoryItemId,
          fromLocationId,
          toLocationId,
          quantity,

          error:
            transferError instanceof Error
              ? transferError.message
              : String(transferError)
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'Inventory transfer could not be completed.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY TRANSFER
    ========================================== */

    const allocationsResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            a.location_id,
            l.name AS location_name,
            a.quantity_allocated

          FROM inventory_allocations AS a

          INNER JOIN inventory_locations AS l
            ON l.location_id =
              a.location_id

          WHERE
            a.inventory_item_id = ?
            AND a.location_id IN (?, ?)

          ORDER BY
            a.location_id
        `)
        .bind(
          inventoryItemId,
          fromLocationId,
          toLocationId
        )
        .all();


    return Response.json(
      {
        ok: true,

        transfer: {
          inventoryItemId,

          productId:
            inventoryItem.product_id,

          productName:
            inventoryItem.product_name,

          quantity,

          fromLocation: {
            locationId:
              fromLocation.location_id,

            name:
              fromLocation.name
          },

          toLocation: {
            locationId:
              toLocation.location_id,

            name:
              toLocation.name
          },

          reason:
            reason || null
        },

        allocations:
          (allocationsResult.results ?? [])
            .map(allocation => ({
              locationId:
                allocation.location_id,

              locationName:
                allocation.location_name,

              quantityAllocated:
                Number(
                  allocation.quantity_allocated
                )
            }))
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );


  } catch (error) {

    console.error(
      'Inventory transfer error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to transfer inventory.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}
    
/* =========================================
   INVENTORY
========================================== */

if (url.pathname === '/inventory') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'GET') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  try {

    /*
     * Expire old reservations before calculating
     * currently held inventory.
     */
    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations
        SET
          status = 'expired',
          updated_at = CURRENT_TIMESTAMP
        WHERE
          status = 'active'
          AND julianday(expires_at) <= julianday('now')
      `)
      .run();


    /*
     * Find the currently active inventory drop.
     */
    const activeDrop =
      await env.OBA_DB
        .prepare(`
          SELECT
            drop_id,
            name,
            sales_start_at,
            sales_end_at,
            fulfillment_start_date,
            fulfillment_end_date,
            status
          FROM inventory_drops
          WHERE status = 'active'
          ORDER BY created_at DESC
          LIMIT 1
        `)
        .first();

    if (!activeDrop) {
      return Response.json(
        {
          ok: true,
          drop: null,
          items: []
        },
        {
          headers: corsHeaders
        }
      );
    }


    /*
     * Calculate authoritative availability.
     *
     * available =
     * total
     * - sold
     * - units in active, unexpired reservations
     *
     * active_cart_count counts reservations/carts,
     * NOT individual cookie units.
     */
    const inventoryResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,
            i.status,
            COALESCE((SELECT SUM(a.quantity_allocated)
              FROM inventory_allocations a JOIN inventory_locations l ON l.location_id=a.location_id
              WHERE a.inventory_item_id=i.inventory_item_id AND a.status='active'
                AND l.location_type='online' AND l.status='active'),0) AS online_quantity,

            COALESCE(
              SUM(
                CASE
                  WHEN
                    r.status = 'active'
                    AND julianday(r.expires_at) > julianday('now')
                  THEN ri.quantity
                  ELSE 0
                END
              ),
              0
            ) AS quantity_reserved,

            COUNT(
              DISTINCT CASE
                WHEN
                  r.status = 'active'
                  AND julianday(r.expires_at) > julianday('now')
                THEN r.reservation_id
                ELSE NULL
              END
            ) AS active_cart_count

          FROM inventory_items AS i

          LEFT JOIN cart_reservation_items AS ri
            ON ri.inventory_item_id =
              i.inventory_item_id

          LEFT JOIN cart_reservations AS r
            ON r.reservation_id =
              ri.reservation_id

          WHERE
            i.drop_id = ?

          GROUP BY
            i.inventory_item_id,
            i.product_id,
            i.product_name,
            i.quantity_total,
            i.quantity_sold,
            i.status

          ORDER BY
            i.inventory_item_id
        `)
        .bind(activeDrop.drop_id)
        .all();


    const items =
      (inventoryResult.results ?? [])
        .map(item => {

          const total =
            Number(item.quantity_total);

          const sold =
            Number(item.quantity_sold);

          const reserved =
            Number(item.quantity_reserved);

          const available =
            Math.max(
              0,
              Number(item.online_quantity) -
              reserved
            );

          return {
            inventoryItemId:
              item.inventory_item_id,

            productId:
              item.product_id,

            productName:
              item.product_name,

            total,

            sold,

            reserved,

            available,

            activeCartCount:
              Number(
                item.active_cart_count
              ),

            status:
              item.status
          };
        });


    return Response.json(
      {
        ok: true,

        drop: {
          dropId:
            activeDrop.drop_id,

          name:
            activeDrop.name,

          salesStartAt:
            activeDrop.sales_start_at,

          salesEndAt:
            activeDrop.sales_end_at,

          fulfillmentStartDate:
            activeDrop.fulfillment_start_date,

          fulfillmentEndDate:
            activeDrop.fulfillment_end_date,

          status:
            activeDrop.status
        },

        items
      },
      {
        headers: corsHeaders
      }
    );

  } catch (error) {
    console.error(
      'Inventory lookup error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to load current inventory.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   CART RESERVATION
========================================== */

if (url.pathname === '/cart-reservation') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     CART ID VALIDATION
  ========================================== */

  const cartId =
    typeof body.cartId === 'string'
      ? body.cartId.trim()
      : '';

  const cartIdPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (
    !cartId ||
    !cartIdPattern.test(cartId)
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid cart ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     CART ITEM VALIDATION
  ========================================== */

  if (
    !Array.isArray(body.items) ||
    body.items.length === 0
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Your cart is empty.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }

  const requestedItems = [];
  const seenProductIds = new Set();

  for (const item of body.items) {

    const productId =
      typeof item?.id === 'string'
        ? item.id.trim()
        : '';

    const product =
      Object.hasOwn(COOKIE_CATALOG,productId) ? COOKIE_CATALOG[productId] : null;

    if (!product) {
      return Response.json(
        {
          ok: false,
          error:
            `Unknown product: ${productId}`
        },
        {
          status: 400,
          headers: corsHeaders
        }
      );
    }

    if (seenProductIds.has(productId)) {
      return Response.json(
        {
          ok: false,
          error:
            `Duplicate cart item: ${product.name}`
        },
        {
          status: 400,
          headers: corsHeaders
        }
      );
    }

    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 24
    ) {
      return Response.json(
        {
          ok: false,
          error:
            `Invalid quantity for ${product.name}.`
        },
        {
          status: 400,
          headers: corsHeaders
        }
      );
    }

    seenProductIds.add(productId);

    requestedItems.push({
      productId,
      productName:
        product.name,
      quantity:
        item.quantity
    });
  }


  try {

    /* =========================================
       EXPIRE OLD RESERVATIONS
    ========================================== */

    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations
        SET
          status = 'expired',
          updated_at = CURRENT_TIMESTAMP
        WHERE
          status = 'active'
          AND julianday(expires_at) <= julianday('now')
      `)
      .run();


    /* =========================================
       ACTIVE DROP
    ========================================== */

    const activeDrop =
      await env.OBA_DB
        .prepare(`
          SELECT
            drop_id,
            name
          FROM inventory_drops
          WHERE status = 'active'
          ORDER BY created_at DESC
          LIMIT 1
        `)
        .first();

    if (!activeDrop) {
      return Response.json(
        {
          ok: false,
          error:
            'There is no active cookie drop.'
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       EXISTING RESERVATION
    ========================================== */

    const existingReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            status,
            expires_at,
            extension_count
          FROM cart_reservations
          WHERE
            cart_id = ?
            AND drop_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')
          LIMIT 1
        `)
        .bind(
          cartId,
          activeDrop.drop_id
        )
        .first();

    /* =========================================
      UPDATE EXISTING ACTIVE RESERVATION
    ========================================== */

    if (existingReservation && existingReservation.status === 'active') {
      // Do not let legacy cart edits rewrite a pack-backed reservation.
      const packDetails=await env.OBA_DB.prepare(`SELECT reservation_id FROM giraffe_pack_reservation_details
        WHERE reservation_id=? LIMIT 1`).bind(existingReservation.reservation_id).first();
      if(packDetails)return Response.json({ok:false,error:'This cart holds a Giraffe Pack. Release the pack hold before editing individual cookies.',packReservation:true},
        {status:409,headers:corsHeaders});
    }

    if (
      existingReservation &&
      existingReservation.status === 'active'
    ) {

      /*
      * Load the inventory records for this drop.
      *
      * We need the database inventory_item_id for
      * each requested product before constructing
      * the atomic update batch.
      */
      const existingInventoryResult =
        await env.OBA_DB
          .prepare(`
            SELECT
              inventory_item_id,
              product_id,
              product_name,
              quantity_total,
              quantity_sold,
              status
            FROM inventory_items
            WHERE drop_id = ?
            ORDER BY inventory_item_id
          `)
          .bind(activeDrop.drop_id)
          .all();

      const existingInventoryByProduct =
        new Map(
          (existingInventoryResult.results ?? [])
            .map(item => [
              item.product_id,
              item
            ])
        );


      /*
      * Every requested product must still exist
      * and remain active.
      */
      for (const requestedItem of requestedItems) {

        const inventoryItem =
          existingInventoryByProduct.get(
            requestedItem.productId
          );

        if (
          !inventoryItem ||
          inventoryItem.status !== 'active'
        ) {
          return Response.json(
            {
              ok: false,
              error:
                `${requestedItem.productName} is not currently available.`,
              inventoryChanged: true,
            },
            {
              status: 409,
              headers: corsHeaders
            }
          );
        }
      }

       /*
        * Revalidate the ENTIRE requested cart before
        * updating an existing reservation.
        *
        * This is required even when a requested
        * quantity did not change.
        *
        * The database UPDATE/INSERT triggers protect
        * quantities that are actually mutated, but an
        * unchanged reservation item does not execute
        * either trigger.
        *
        * excludeReservationId prevents this cart's
        * current hold from being counted against
        * itself while determining whether its desired
        * quantities can still be supported.
        */
        const unavailableExistingItems =
          await getUnavailableReservationItems(
            env,
            activeDrop.drop_id,
            requestedItems,
            existingReservation.reservation_id
          );

        if (unavailableExistingItems.length > 0) {
          return Response.json(
            {
              ok: false,

              error:
                'One or more cookies are no longer available in the requested quantity.',

              inventoryChanged: true,

              unavailableItems:
                unavailableExistingItems
            },
            {
              status: 409,
              headers: corsHeaders
            }
          );
        }

      /*
      * Load the cart's currently reserved items.
      */
      const currentReservationItemsResult =
        await env.OBA_DB
          .prepare(`
            SELECT
              ri.reservation_item_id,
              ri.inventory_item_id,
              ri.quantity,
              i.product_id,
              i.product_name

            FROM cart_reservation_items AS ri

            INNER JOIN inventory_items AS i
              ON i.inventory_item_id =
                ri.inventory_item_id

            WHERE
              ri.reservation_id = ?

            ORDER BY
              ri.reservation_item_id
          `)
          .bind(
            existingReservation.reservation_id
          )
          .all();

      const currentReservationItems =
        currentReservationItemsResult.results ?? [];

      const currentByProduct =
        new Map(
          currentReservationItems.map(item => [
            item.product_id,
            item
          ])
        );

      const requestedByProduct =
        new Map(
          requestedItems.map(item => [
            item.productId,
            item
          ])
        );


      /* =========================================
        PREPARE ATOMIC CART UPDATE
      ========================================== */

      const updateStatements = [];


      /*
      * 1. Update quantities for products already
      *    present in this reservation.
      *
      * The UPDATE inventory trigger excludes the
      * row's OLD quantity while calculating
      * remaining inventory, so changing:
      *
      * Campfire ×2 → Campfire ×3
      *
      * is evaluated against inventory without
      * double-counting this cart's existing hold.
      */
      for (
        const currentItem of
        currentReservationItems
      ) {

        const requestedItem =
          requestedByProduct.get(
            currentItem.product_id
          );

        if (
          requestedItem &&
          Number(currentItem.quantity) !==
            requestedItem.quantity
        ) {
          updateStatements.push(
            env.OBA_DB
              .prepare(`
                UPDATE cart_reservation_items
                SET
                  quantity = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  reservation_item_id = ?
                  AND reservation_id = ?
              `)
              .bind(
                requestedItem.quantity,
                currentItem.reservation_item_id,
                existingReservation.reservation_id
              )
          );
        }
      }


      /*
      * 2. Insert products newly added to the cart.
      *
      * The INSERT inventory trigger protects these
      * additions against overreservation.
      */
      for (const requestedItem of requestedItems) {

        if (
          !currentByProduct.has(
            requestedItem.productId
          )
        ) {
          const inventoryItem =
            existingInventoryByProduct.get(
              requestedItem.productId
            );

          updateStatements.push(
            env.OBA_DB
              .prepare(`
                INSERT INTO cart_reservation_items (
                  reservation_id,
                  inventory_item_id,
                  quantity
                )
                VALUES (?, ?, ?)
              `)
              .bind(
                existingReservation.reservation_id,
                inventoryItem.inventory_item_id,
                requestedItem.quantity
              )
          );
        }
      }


      /*
      * 3. Remove products no longer present in the
      *    browser cart.
      */
      for (
        const currentItem of
        currentReservationItems
      ) {

        if (
          !requestedByProduct.has(
            currentItem.product_id
          )
        ) {
          updateStatements.push(
            env.OBA_DB
              .prepare(`
                DELETE FROM cart_reservation_items
                WHERE
                  reservation_item_id = ?
                  AND reservation_id = ?
              `)
              .bind(
                currentItem.reservation_item_id,
                existingReservation.reservation_id
              )
          );
        }
      }


      /*
      * Touch the reservation itself without changing:
      *
      * reservation_id
      * expires_at
      * extension_count
      *
      * A normal cart edit therefore does NOT renew
      * the customer's 15-minute inventory hold.
      */
      updateStatements.push(
        env.OBA_DB
          .prepare(`
            UPDATE cart_reservations
            SET
              updated_at = CURRENT_TIMESTAMP
            WHERE
              reservation_id = ?
              AND cart_id = ?
              AND drop_id = ?
              AND status = 'active'
              AND julianday(expires_at) > julianday('now')
          `)
          .bind(
            existingReservation.reservation_id,
            cartId,
            activeDrop.drop_id
          )
      );


      /* =========================================
        EXECUTE ATOMIC CART UPDATE
      ========================================== */

      try {
        await env.OBA_DB.batch(
          updateStatements
        );

      } catch (reservationUpdateError) {

        console.warn(
          'Cart reservation could not be updated.',
          {
            cartId,
            reservationId:
              existingReservation.reservation_id,
            dropId:
              activeDrop.drop_id,

            error:
              reservationUpdateError instanceof Error
                ? reservationUpdateError.message
                : String(
                    reservationUpdateError
                  )
          }
        );

        const unavailableItems =
          await getUnavailableReservationItems(
            env,
            activeDrop.drop_id,
            requestedItems,
            existingReservation.reservation_id
          );

        return Response.json(
          {
            ok: false,
            error:
              'One or more cookies are no longer available in the requested quantity.',
            inventoryChanged: true,
           unavailableItems
          },
          {
            status: 409,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
        VERIFY UPDATED RESERVATION
      ========================================== */

      const updatedReservation =
        await env.OBA_DB
          .prepare(`
            SELECT
              reservation_id,
              cart_id,
              drop_id,
              status,
              expires_at,
              extension_count
            FROM cart_reservations
            WHERE
              reservation_id = ?
              AND status = 'active'
              AND julianday(expires_at) > julianday('now')
            LIMIT 1
          `)
          .bind(
            existingReservation.reservation_id
          )
          .first();

      const updatedItemsResult =
        await env.OBA_DB
          .prepare(`
            SELECT
              i.product_id,
              i.product_name,
              ri.quantity

            FROM cart_reservation_items AS ri

            INNER JOIN inventory_items AS i
              ON i.inventory_item_id =
                ri.inventory_item_id

            WHERE
              ri.reservation_id = ?

            ORDER BY
              i.inventory_item_id
          `)
          .bind(
            existingReservation.reservation_id
          )
          .all();

      const updatedItems =
        updatedItemsResult.results ?? [];


      /*
      * Verify that the database now represents
      * exactly the requested browser cart.
      */
      let updateVerified =
        Boolean(updatedReservation) &&
        updatedItems.length ===
          requestedItems.length;

      if (updateVerified) {

        const updatedByProduct =
          new Map(
            updatedItems.map(item => [
              item.product_id,
              Number(item.quantity)
            ])
          );

        for (
          const requestedItem of requestedItems
        ) {
          if (
            updatedByProduct.get(
              requestedItem.productId
            ) !== requestedItem.quantity
          ) {
            updateVerified = false;
            break;
          }
        }
      }


      /*
      * The reservation's hold deadline must not
      * change during an ordinary cart edit.
      */
      if (
        updateVerified &&
        updatedReservation.expires_at !==
          existingReservation.expires_at
      ) {
        updateVerified = false;
      }


      if (!updateVerified) {

        console.error(
          'CRITICAL: Cart reservation update completed but verification failed.',
          {
            cartId,
            reservationId:
              existingReservation.reservation_id
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'The updated cookie reservation could not be verified.'
          },
          {
            status: 500,
            headers: corsHeaders
          }
        );
      }


      return Response.json(
        {
          ok: true,

          reservationUpdated: true,

          reservation: {
            reservationId:
              updatedReservation.reservation_id,

            cartId:
              updatedReservation.cart_id,

            dropId:
              updatedReservation.drop_id,

            status:
              updatedReservation.status,

            expiresAt:
              updatedReservation.expires_at,

            extensionCount:
              Number(
                updatedReservation.extension_count
              ),

            items:
              updatedItems.map(item => ({
                productId:
                  item.product_id,

                productName:
                  item.product_name,

                quantity:
                  Number(item.quantity)
              }))
          }
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }

   /*
    * Every new hold receives its own reservation ID.
    * Expired/released reservations remain as history.
    */
    const reservationId =
      crypto.randomUUID();

   /*
    * Initial reservation timing:
    *
    * 15 minutes of normal shopping time
    * + 30 seconds of protected renewal grace.
    *
    * The frontend will eventually show the
    * "Still hungry?" prompt 30 seconds before
    * this authoritative hard expiration.
    */
    const expiresAt =
      new Date(
        Date.now() +
        (15 * 60 * 1000) +
        (30 * 1000)
      ).toISOString();


    /* =========================================
       LOAD INVENTORY RECORDS
    ========================================== */

    const inventoryResult =
      await env.OBA_DB
        .prepare(`
          SELECT
            inventory_item_id,
            product_id,
            product_name,
            quantity_total,
            quantity_sold,
            status
          FROM inventory_items
          WHERE drop_id = ?
          ORDER BY inventory_item_id
        `)
        .bind(activeDrop.drop_id)
        .all();

    const inventoryByProduct =
      new Map(
        (inventoryResult.results ?? [])
          .map(item => [
            item.product_id,
            item
          ])
      );

    for (const requestedItem of requestedItems) {

      const inventoryItem =
        inventoryByProduct.get(
          requestedItem.productId
        );

      if (
        !inventoryItem ||
        inventoryItem.status !== 'active'
      ) {
        return Response.json(
          {
            ok: false,
            error:
              `${requestedItem.productName} is not currently available.`
          },
          {
            status: 409,
            headers: corsHeaders
          }
        );
      }
    }


    /* Do not create new legacy reservations using global physical stock.
       The production D1 trigger must ALSO enforce this atomically. */
    const unavailableNewItems = await getUnavailableReservationItems(
      env, activeDrop.drop_id, requestedItems
    );
    if (unavailableNewItems.length) {
      return Response.json({
        ok: false,
        error: 'Some cookies are unavailable for Online orders.',
        inventoryChanged: true,
        unavailableItems: unavailableNewItems
      }, { status: 409, headers: corsHeaders });
    }

    /* =========================================
       PREPARE ATOMIC RESERVATION BATCH
    ========================================== */

    const statements = [];

    statements.push(
  env.OBA_DB
    .prepare(`
      INSERT INTO cart_reservations (
        reservation_id,
        cart_id,
        drop_id,
        status,
        expires_at,
        extension_count
      )
      VALUES (?, ?, ?, 'active', ?, 0)
    `)
    .bind(
      reservationId,
      cartId,
      activeDrop.drop_id,
      expiresAt
    )
);

/*
 * Insert every requested item directly.
 *
 * The D1 trigger:
 * prevent_inventory_overreservation
 *
 * is the database-level inventory guard.
 *
 * If any requested quantity exceeds the remaining
 * sellable inventory, the trigger raises
 * "insufficient_inventory".
 *
 * Because these statements execute inside the same
 * D1 batch as the reservation INSERT, that database
 * error causes the entire batch to roll back,
 * including the cart_reservations row.
 */
for (const requestedItem of requestedItems) {

  const inventoryItem =
    inventoryByProduct.get(
      requestedItem.productId
    );

  statements.push(
    env.OBA_DB
      .prepare(`
        INSERT INTO cart_reservation_items (
          reservation_id,
          inventory_item_id,
          quantity
        )
        VALUES (?, ?, ?)
      `)
      .bind(
        reservationId,
        inventoryItem.inventory_item_id,
        requestedItem.quantity
      )
  );
}


    let batchResults;

    try {
      batchResults =
        await env.OBA_DB.batch(
          statements
        );
    } catch (reservationError) {

      console.warn(
        'Cart reservation could not be created.',
        {
          cartId,
          dropId:
            activeDrop.drop_id,
          error:
            reservationError instanceof Error
              ? reservationError.message
              : String(reservationError)
        }
      );

      const unavailableItems =
        await getUnavailableReservationItems(
          env,
          activeDrop.drop_id,
          requestedItems
        );

      return Response.json(
        {
          ok: false,
          error:
            'One or more cookies are no longer available in the requested quantity.',
          inventoryChanged: true,
          unavailableItems
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY RESERVATION
    ========================================== */

    const savedReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count
          FROM cart_reservations
          WHERE reservation_id = ?
          LIMIT 1
        `)
        .bind(reservationId)
        .first();

    const savedItems =
      await env.OBA_DB
        .prepare(`
          SELECT
            i.product_id,
            i.product_name,
            ri.quantity

          FROM cart_reservation_items AS ri

          INNER JOIN inventory_items AS i
            ON i.inventory_item_id =
              ri.inventory_item_id

          WHERE
            ri.reservation_id = ?

          ORDER BY
            i.inventory_item_id
        `)
        .bind(reservationId)
        .all();

    if (
      !savedReservation ||
      savedReservation.status !== 'active' ||
      (savedItems.results ?? []).length !==
        requestedItems.length
    ) {
      console.error(
        'CRITICAL: Reservation batch completed but verification failed.',
        {
          cartId,
          reservationId
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'The cookie reservation could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        reservation: {
          reservationId:
            savedReservation.reservation_id,

          cartId:
            savedReservation.cart_id,

          dropId:
            savedReservation.drop_id,

          status:
            savedReservation.status,

          expiresAt:
            savedReservation.expires_at,

          extensionCount:
            Number(
              savedReservation.extension_count
            ),

          items:
            (savedItems.results ?? [])
              .map(item => ({
                productId:
                  item.product_id,

                productName:
                  item.product_name,

                quantity:
                  Number(item.quantity)
              }))
        }
      },
      {
        status: 201,
        headers: corsHeaders
      }
    );

  } catch (error) {
    console.error(
      'Cart reservation error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to reserve your cookies.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   CART CHECKOUT PROTECTION
========================================== */

if (
  url.pathname ===
  '/cart-reservation/checkout-protection'
) {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     CART ID VALIDATION
  ========================================== */

  const cartId =
    typeof body.cartId === 'string'
      ? body.cartId.trim()
      : '';

  const cartIdPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (
    !cartId ||
    !cartIdPattern.test(cartId)
  ) {
    return Response.json(
      {
        ok: false,
        error: 'Invalid cart ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /* =========================================
       FIND ACTIVE RESERVATION
    ========================================== */

    /*
     * Do not revive an expired reservation.
     *
     * Checkout protection is available only
     * while the customer's inventory hold is
     * still active and authoritative.
     */
    const activeReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count,
            checkout_protection_used

          FROM cart_reservations

          WHERE
            cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')

          ORDER BY created_at DESC
          LIMIT 1
        `)
        .bind(cartId)
        .first();


    if (!activeReservation) {

      /*
       * Keep stale historical rows accurate.
       */
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations
          SET
            status = 'expired',
            updated_at = CURRENT_TIMESTAMP
          WHERE
            cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) <= julianday('now')
        `)
        .bind(cartId)
        .run();

      return Response.json(
        {
          ok: false,

          error:
            'Your cookie hold has expired.',

          reservationExpired: true
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       ALREADY USED
    ========================================== */

    /*
     * Checkout protection is one-time.
     *
     * A duplicate frontend request must never
     * award another five-minute floor.
     */
    if (
      Number(
        activeReservation
          .checkout_protection_used
      ) === 1
    ) {
      return Response.json(
        {
          ok: true,

          checkoutProtectionApplied: false,
          checkoutProtectionAlreadyUsed: true,

          reservation: {
            reservationId:
              activeReservation.reservation_id,

            cartId:
              activeReservation.cart_id,

            dropId:
              activeReservation.drop_id,

            status:
              activeReservation.status,

            expiresAt:
              activeReservation.expires_at,

            extensionCount:
              Number(
                activeReservation.extension_count
              ),

            checkoutProtectionUsed: true
          }
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       APPLY ONE-TIME CHECKOUT PROTECTION
    ========================================== */

    /*
     * The first qualifying checkout interaction
     * consumes checkout protection.
     *
     * If fewer than five minutes remain:
     *   expires_at = now + 5 minutes
     *
     * If five minutes or more remain:
     *   preserve the existing expires_at
     *
     * Either way, mark the protection as used.
     *
     * This is deliberately independent of
     * extension_count / "Keep My Cookies".
     */
    const protectionResult =
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations

          SET
            expires_at =
              CASE
                WHEN
                  julianday(expires_at) <
                  julianday(
                    'now',
                    '+5 minutes'
                  )
                THEN
                  datetime(
                    'now',
                    '+5 minutes'
                  )
                ELSE
                  expires_at
              END,

            checkout_protection_used = 1,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')
            AND checkout_protection_used = 0
        `)
        .bind(
          activeReservation.reservation_id,
          cartId
        )
        .run();


    /* =========================================
       VERIFY / HANDLE REQUEST RACE
    ========================================== */

    const protectedReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count,
            checkout_protection_used

          FROM cart_reservations

          WHERE
            reservation_id = ?
            AND cart_id = ?

          LIMIT 1
        `)
        .bind(
          activeReservation.reservation_id,
          cartId
        )
        .first();


    if (
      protectedReservation &&
      protectedReservation.status === 'active' &&
      Number(
        protectedReservation
          .checkout_protection_used
      ) === 1 &&
      Date.parse(
        protectedReservation.expires_at
      ) > Date.now()
    ) {

      /*
       * meta.changes === 1 means this request
       * consumed the protection.
       *
       * meta.changes === 0 with the flag now at
       * 1 means another simultaneous request won
       * the race. Treat that as an idempotent
       * success, but do not grant more time.
       */
      const appliedByThisRequest =
        protectionResult.meta?.changes === 1;

      return Response.json(
        {
          ok: true,

          checkoutProtectionApplied:
            appliedByThisRequest,

          checkoutProtectionAlreadyUsed:
            !appliedByThisRequest,

          reservation: {
            reservationId:
              protectedReservation.reservation_id,

            cartId:
              protectedReservation.cart_id,

            dropId:
              protectedReservation.drop_id,

            status:
              protectedReservation.status,

            expiresAt:
              protectedReservation.expires_at,

            extensionCount:
              Number(
                protectedReservation.extension_count
              ),

            checkoutProtectionUsed: true
          }
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }


    /*
     * If the reservation expired during the
     * request, clean up its historical state.
     * Never revive it here.
     */
    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations
        SET
          status = 'expired',
          updated_at = CURRENT_TIMESTAMP
        WHERE
          reservation_id = ?
          AND status = 'active'
          AND julianday(expires_at) <= julianday('now')
      `)
      .bind(
        activeReservation.reservation_id
      )
      .run();


    return Response.json(
      {
        ok: false,

        error:
          'Your cookie hold could not be protected for checkout.',

        reservationExpired: true
      },
      {
        status: 409,
        headers: corsHeaders
      }
    );

  } catch (error) {
    console.error(
      'Cart checkout protection error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to protect your cookie reservation for checkout.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   CART RESERVATION RENEWAL
========================================== */

if (url.pathname === '/cart-reservation/renew') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     CART ID VALIDATION
  ========================================== */

  const cartId =
    typeof body.cartId === 'string'
      ? body.cartId.trim()
      : '';

  const cartIdPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (
    !cartId ||
    !cartIdPattern.test(cartId)
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid cart ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /*
     * IMPORTANT:
     *
     * Do NOT expire reservations before looking
     * for this cart.
     *
     * A renewal is allowed only while the
     * reservation is still active and before its
     * authoritative expires_at deadline.
     *
     * Once expires_at has passed, this endpoint
     * must never revive the old hold.
     */


    /* =========================================
       FIND ACTIVE RESERVATION
    ========================================== */

    const activeReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count,

            CAST(
              (
                julianday(expires_at) -
                julianday('now')
              ) * 86400
              AS INTEGER
            ) AS seconds_remaining

          FROM cart_reservations

          WHERE
            cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')

          ORDER BY created_at DESC
          LIMIT 1
        `)
        .bind(cartId)
        .first();


    /*
     * The hold has already expired, was released,
     * or otherwise no longer exists.
     *
     * We deliberately do NOT revive it here.
     * The frontend will later use a fresh
     * availability check/reservation instead.
     */
    if (!activeReservation) {

      /*
       * Clean up any stale active row so its
       * historical status accurately reflects
       * expiration.
       */
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations
          SET
            status = 'expired',
            updated_at = CURRENT_TIMESTAMP
          WHERE
            cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) <= julianday('now')
        `)
        .bind(cartId)
        .run();

      return Response.json(
        {
          ok: false,

          error:
            'Your cookie hold has expired.',

          reservationExpired: true
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    const secondsRemaining =
      Number(
        activeReservation.seconds_remaining
      );


    /* =========================================
       RENEWAL LIMIT
    ========================================== */

    /*
     * OBA currently allows one renewal.
     *
     * Initial hold:
     * 15 minutes + 30-second protected grace
     *
     * Renewal:
     * one additional 15 minutes
     *
     * extension_count:
     * 0 = never renewed
     * 1 = renewal already used
     */
    if (
      Number(
        activeReservation.extension_count
      ) >= 1
    ) {
      return Response.json(
        {
          ok: false,

          error:
            'This cookie hold has already been extended.',

          renewalLimitReached: true,

          reservation: {
            reservationId:
              activeReservation.reservation_id,

            expiresAt:
              activeReservation.expires_at,

            extensionCount:
              Number(
                activeReservation.extension_count
              )
          }
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       RENEWAL WINDOW
    ========================================== */

    /*
     * Renewal is intentionally available only
     * during the final protected 30 seconds.
     *
     * This prevents ordinary browsing or an early
     * button press from turning the reservation
     * into an indefinite hold.
     *
     * Because the initial reservation lasts
     * 15 minutes + 30 seconds, the frontend can
     * show "Still hungry?" after 15 minutes and
     * the customer has the remaining 30 seconds
     * to explicitly keep the cookies.
     */
    if (
      !Number.isFinite(secondsRemaining) ||
      secondsRemaining > 30
    ) {
      return Response.json(
        {
          ok: false,

          error:
            'This cookie hold is not ready for renewal yet.',

          renewalNotAvailableYet: true,

          secondsRemaining:
            Number.isFinite(
              secondsRemaining
            )
              ? Math.max(
                  0,
                  secondsRemaining
                )
              : null,

          reservation: {
            reservationId:
              activeReservation.reservation_id,

            expiresAt:
              activeReservation.expires_at,

            extensionCount:
              Number(
                activeReservation.extension_count
              )
          }
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       ATOMIC RENEWAL
    ========================================== */

    /*
     * Extend from the CURRENT authoritative
     * expiration, not from browser time.
     *
     * The conditional UPDATE protects against:
     *
     * - duplicate renewal requests
     * - renewal after expiration
     * - renewal outside the 30-second window
     * - a released reservation
     * - a second extension
     *
     * The database therefore remains authoritative
     * even if multiple browser requests race.
     */
    const renewalResult =
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations

          SET
            expires_at =
              datetime(
                expires_at,
                '+15 minutes'
              ),

            extension_count =
              extension_count + 1,

            updated_at =
              CURRENT_TIMESTAMP

          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')
            AND extension_count = 0
            AND (
              julianday(expires_at) -
              julianday('now')
            ) * 86400 <= 30
        `)
        .bind(
          activeReservation.reservation_id,
          cartId
        )
        .run();


    /* =========================================
       HANDLE LOST RENEWAL RACE
    ========================================== */

    if (
      renewalResult.meta?.changes !== 1
    ) {
      const currentReservation =
        await env.OBA_DB
          .prepare(`
            SELECT
              reservation_id,
              cart_id,
              drop_id,
              status,
              expires_at,
              extension_count

            FROM cart_reservations

            WHERE
              reservation_id = ?
              AND cart_id = ?

            LIMIT 1
          `)
          .bind(
            activeReservation.reservation_id,
            cartId
          )
          .first();


      /*
       * A duplicate request may arrive just after
       * the first renewal succeeds.
       *
       * Do not perform another extension.
       */
      if (
        currentReservation &&
        currentReservation.status === 'active' &&
        Number(
          currentReservation.extension_count
        ) === 1
      ) {
        return Response.json(
          {
            ok: true,

            reservationRenewed: false,
            alreadyRenewed: true,

            reservation: {
              reservationId:
                currentReservation.reservation_id,

              cartId:
                currentReservation.cart_id,

              dropId:
                currentReservation.drop_id,

              status:
                currentReservation.status,

              expiresAt:
                currentReservation.expires_at,

              extensionCount:
                Number(
                  currentReservation.extension_count
                )
            }
          },
          {
            status: 200,
            headers: corsHeaders
          }
        );
      }


      /*
       * If it expired while the request was being
       * processed, mark the stale active row as
       * expired. Never revive it.
       */
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations
          SET
            status = 'expired',
            updated_at = CURRENT_TIMESTAMP
          WHERE
            reservation_id = ?
            AND status = 'active'
            AND julianday(expires_at) <= julianday('now')
        `)
        .bind(
          activeReservation.reservation_id
        )
        .run();


      return Response.json(
        {
          ok: false,

          error:
            'Your cookie hold could not be renewed.',

          reservationExpired: true
        },
        {
          status: 409,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY RENEWAL
    ========================================== */

    const renewedReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count

          FROM cart_reservations

          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')

          LIMIT 1
        `)
        .bind(
          activeReservation.reservation_id,
          cartId
        )
        .first();


    if (
      !renewedReservation ||
      Number(
        renewedReservation.extension_count
      ) !== 1
    ) {
      console.error(
        'CRITICAL: Cart reservation renewal could not be verified.',
        {
          cartId,
          reservationId:
            activeReservation.reservation_id
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'The cookie reservation renewal could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        reservationRenewed: true,
        alreadyRenewed: false,

        reservation: {
          reservationId:
            renewedReservation.reservation_id,

          cartId:
            renewedReservation.cart_id,

          dropId:
            renewedReservation.drop_id,

          status:
            renewedReservation.status,

          expiresAt:
            renewedReservation.expires_at,

          extensionCount:
            Number(
              renewedReservation.extension_count
            )
        }
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );

  } catch (error) {
    console.error(
      'Cart reservation renewal error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to renew your cookie reservation.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

/* =========================================
   CART RESERVATION RELEASE
========================================== */

if (url.pathname === '/cart-reservation/release') {

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }

  if (request.method !== 'POST') {
    return Response.json(
      {
        ok: false,
        error: 'Method Not Allowed'
      },
      {
        status: 405,
        headers: corsHeaders
      }
    );
  }

  let body;

  try {
    body = await request.json();
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          'Request body must be valid JSON.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  /* =========================================
     CART ID VALIDATION
  ========================================== */

  const cartId =
    typeof body.cartId === 'string'
      ? body.cartId.trim()
      : '';

  const cartIdPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (
    !cartId ||
    !cartIdPattern.test(cartId)
  ) {
    return Response.json(
      {
        ok: false,
        error:
          'Invalid cart ID.'
      },
      {
        status: 400,
        headers: corsHeaders
      }
    );
  }


  try {

    /* =========================================
       EXPIRE OLD RESERVATIONS
    ========================================== */

    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations
        SET
          status = 'expired',
          updated_at = CURRENT_TIMESTAMP
        WHERE
          status = 'active'
          AND julianday(expires_at) <= julianday('now')
      `)
      .run();


    /* =========================================
       FIND ACTIVE RESERVATION
    ========================================== */

    const activeReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count
          FROM cart_reservations
          WHERE
            cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')
          ORDER BY created_at DESC
          LIMIT 1
        `)
        .bind(cartId)
        .first();


    /*
     * Releasing an already expired/released cart
     * is intentionally safe and idempotent.
     *
     * There is nothing left for the server to
     * release, so return success rather than an
     * error.
     */
    if (!activeReservation) {
      return Response.json(
        {
          ok: true,
          reservationReleased: false,
          alreadyReleased: true
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       RELEASE RESERVATION
    ========================================== */

    const releaseResult =
      await env.OBA_DB
        .prepare(`
          UPDATE cart_reservations
          SET
            status = 'released',
            updated_at = CURRENT_TIMESTAMP
          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND status = 'active'
            AND julianday(expires_at) > julianday('now')
        `)
        .bind(
          activeReservation.reservation_id,
          cartId
        )
        .run();


    /*
     * If another request changed the reservation
     * between our SELECT and UPDATE, do not claim
     * that this request performed the release.
     *
     * The desired end state is still satisfied:
     * this cart no longer has that active hold.
     */
    if (releaseResult.meta?.changes !== 1) {

      const stillActive =
        await env.OBA_DB
          .prepare(`
            SELECT reservation_id
            FROM cart_reservations
            WHERE
              reservation_id = ?
              AND cart_id = ?
              AND status = 'active'
              AND julianday(expires_at) > julianday('now')
            LIMIT 1
          `)
          .bind(
            activeReservation.reservation_id,
            cartId
          )
          .first();

      if (stillActive) {
        console.error(
          'Cart reservation release did not complete.',
          {
            cartId,
            reservationId:
              activeReservation.reservation_id
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'The cookie reservation could not be released.'
          },
          {
            status: 500,
            headers: corsHeaders
          }
        );
      }

      return Response.json(
        {
          ok: true,
          reservationReleased: false,
          alreadyReleased: true
        },
        {
          status: 200,
          headers: corsHeaders
        }
      );
    }


    /* =========================================
       VERIFY RELEASE
    ========================================== */

    const releasedReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            expires_at,
            extension_count
          FROM cart_reservations
          WHERE reservation_id = ?
          LIMIT 1
        `)
        .bind(
          activeReservation.reservation_id
        )
        .first();

    if (
      !releasedReservation ||
      releasedReservation.status !== 'released'
    ) {
      console.error(
        'CRITICAL: Cart reservation release could not be verified.',
        {
          cartId,
          reservationId:
            activeReservation.reservation_id
        }
      );

      return Response.json(
        {
          ok: false,
          error:
            'The cookie reservation release could not be verified.'
        },
        {
          status: 500,
          headers: corsHeaders
        }
      );
    }


    return Response.json(
      {
        ok: true,

        reservationReleased: true,
        alreadyReleased: false,

        reservation: {
          reservationId:
            releasedReservation.reservation_id,

          cartId:
            releasedReservation.cart_id,

          dropId:
            releasedReservation.drop_id,

          status:
            releasedReservation.status,

          expiresAt:
            releasedReservation.expires_at,

          extensionCount:
            Number(
              releasedReservation.extension_count
            )
        }
      },
      {
        status: 200,
        headers: corsHeaders
      }
    );

  } catch (error) {
    console.error(
      'Cart reservation release error:',
      error
    );

    return Response.json(
      {
        ok: false,
        error:
          'Unable to release your cookie reservation.'
      },
      {
        status: 500,
        headers: corsHeaders
      }
    );
  }
}

    /* =========================================
       DELIVERY QUOTE
    ========================================== */

    if (url.pathname === '/delivery-quote') {

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders
        });
      }

      if (request.method !== 'POST') {
        return Response.json(
          {
            ok: false,
            error: 'Method Not Allowed'
          },
          {
            status: 405,
            headers: corsHeaders
          }
        );
      }

      let body;

      try {
        body = await request.json();
      } catch (error) {
        return Response.json(
          {
            ok: false,
            error:
              'Request body must be valid JSON.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const address =
        typeof body.address === 'string'
          ? body.address.trim()
          : '';

      const city =
        typeof body.city === 'string'
          ? body.city.trim()
          : '';

      const zip =
        typeof body.zip === 'string'
          ? body.zip.trim()
          : '';

      if (
        address.length < 3 ||
        address.length > 200
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid delivery address.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      if (
        city.length < 2 ||
        city.length > 100
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid delivery city.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      if (!/^\d{5}$/.test(zip)) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid 5-digit ZIP code.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const destination =
        `${address}, ${city}, CA ${zip}`;

      try {
        const routesResponse = await fetch(
          'https://routes.googleapis.com/directions/v2:computeRoutes',
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',

              'X-Goog-Api-Key':
                env.GOOGLE_MAPS_API_KEY,

              'X-Goog-FieldMask':
                'routes.distanceMeters,routes.duration'
            },

            body: JSON.stringify({
              origin: {
                address: DELIVERY_ORIGIN
              },

              destination: {
                address: destination
              },

              travelMode: 'DRIVE',

              routingPreference:
                'TRAFFIC_UNAWARE'
            })
          }
        );

        const routesData =
          await routesResponse.json();

        if (!routesResponse.ok) {
          console.error(
            'Google Routes quote error:',
            routesData
          );

          return Response.json(
            {
              ok: false,
              error:
                'Unable to calculate delivery distance.'
            },
            {
              status: 502,
              headers: corsHeaders
            }
          );
        }

        const distanceMeters =
          routesData.routes?.[0]
            ?.distanceMeters;

        const duration =
          routesData.routes?.[0]
            ?.duration ?? null;

        if (
          !Number.isFinite(distanceMeters) ||
          distanceMeters < 0
        ) {
          return Response.json(
            {
              ok: false,
              error:
                'We could not find a driving route to that address.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        const distanceMiles =
          distanceMeters /
          METERS_PER_MILE;

        if (
          distanceMiles >
          MAX_DELIVERY_MILES
        ) {
          return Response.json(
            {
              ok: true,
              available: false,

              distanceMiles:
                Number(
                  distanceMiles.toFixed(2)
                ),

              maxDeliveryMiles:
                MAX_DELIVERY_MILES,

              deliveryFeeCents: null,

              message:
                `Local delivery is currently available within ${MAX_DELIVERY_MILES} driving miles.`
            },
            {
              headers: corsHeaders
            }
          );
        }

        let deliveryFeeCents =
          DELIVERY_BASE_FEE_CENTS;

        if (
          distanceMiles >
          DELIVERY_BASE_MILES
        ) {
          const additionalMiles =
            distanceMiles -
            DELIVERY_BASE_MILES;

          deliveryFeeCents +=
            Math.round(
              additionalMiles *
              DELIVERY_PER_MILE_CENTS
            );
        }

        return Response.json(
          {
            ok: true,
            available: true,

            distanceMiles:
              Number(
                distanceMiles.toFixed(2)
              ),

            distanceMeters,

            duration,

            deliveryFeeCents,

            deliveryFee:
              (
                deliveryFeeCents / 100
              ).toFixed(2),

            maxDeliveryMiles:
              MAX_DELIVERY_MILES
          },
          {
            headers: corsHeaders
          }
        );

      } catch (error) {
        console.error(
          'Delivery quote error:',
          error
        );

        return Response.json(
          {
            ok: false,
            error:
              'Unable to calculate delivery quote.'
          },
          {
            status: 502,
            headers: corsHeaders
          }
        );
      }
    }


    /* =========================================
       CHECKOUT
    ========================================== */

    if (url.pathname === '/checkout') {

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders
        });
      }

      if (request.method !== 'POST') {
        return Response.json(
          {
            ok: false,
            error: 'Method Not Allowed'
          },
          {
            status: 405,
            headers: corsHeaders
          }
        );
      }

      // Payment is sandbox-only until both Square API and Web Payments
      // SDK are migrated together. Never attempt a cross-environment charge.
      if (String(env.SQUARE_ENVIRONMENT || 'sandbox').trim().toLowerCase() !== 'sandbox' ||
          !env.SQUARE_ACCESS_TOKEN || !env.SQUARE_LOCATION_ID) {
        return Response.json({
          ok: false,
          error: 'Secure payment is temporarily unavailable due to Square configuration.'
        }, { status: 503, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
      }

      let body;

      try {
        body = await request.json();
      } catch (error) {
        return Response.json(
          {
            ok: false,
            error:
              'Request body must be valid JSON.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

/* =========================================
   CART ID VALIDATION
========================================== */

const cartId =
  typeof body.cartId === 'string'
    ? body.cartId.trim()
    : '';

const cartIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

if (
  !cartId ||
  !cartIdPattern.test(cartId)
) {
  return Response.json(
    {
      ok: false,
      error:
        'Invalid cart ID. Please refresh the page and try again.'
    },
    {
      status: 400,
      headers: corsHeaders
    }
  );
}

      /* =========================================
         CHECKOUT ATTEMPT ID VALIDATION
      ========================================== */

      const checkoutAttemptId =
        typeof body.checkoutAttemptId === 'string'
          ? body.checkoutAttemptId.trim()
          : '';

      const checkoutAttemptIdPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

      if (
        !checkoutAttemptId ||
        !checkoutAttemptIdPattern.test(
          checkoutAttemptId
        )
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Invalid checkout attempt ID. Please refresh the page and try again.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
         SQUARE PAYMENT SOURCE VALIDATION
      ========================================== */

      if (
        typeof body.sourceId !== 'string' ||
        body.sourceId.trim() === ''
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Missing Square payment source.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
         CUSTOMER VALIDATION
      ========================================== */

      if (
        !body.customer ||
        typeof body.customer !== 'object' ||
        Array.isArray(body.customer)
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Customer information is required.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const firstName =
        typeof body.customer.firstName === 'string'
          ? body.customer.firstName.trim()
          : '';

      const lastName =
        typeof body.customer.lastName === 'string'
          ? body.customer.lastName.trim()
          : '';

      const email =
        typeof body.customer.email === 'string'
          ? body.customer.email
              .trim()
              .toLowerCase()
          : '';

      const phone =
        typeof body.customer.phone === 'string'
          ? body.customer.phone.trim()
          : '';

      if (
        firstName.length < 1 ||
        firstName.length > 80
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid first name.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      if (
        lastName.length < 1 ||
        lastName.length > 80
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid last name.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const emailPattern =
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

      if (
        email.length > 254 ||
        !emailPattern.test(email)
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid email address.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const phoneDigits =
        phone.replace(/\D/g, '');

      if (
        phoneDigits.length < 10 ||
        phoneDigits.length > 15
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please enter a valid phone number.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const squarePhone =
        phoneDigits.length === 10
          ? `+1${phoneDigits}`
          : `+${phoneDigits}`;

      const validatedCustomer = {
        firstName,
        lastName,
        email,
        phone: squarePhone
      };


      /* =========================================
         FULFILLMENT VALIDATION
      ========================================== */

      if (
        !body.fulfillment ||
        typeof body.fulfillment !== 'object' ||
        Array.isArray(body.fulfillment)
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Fulfillment information is required.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const fulfillmentType =
        typeof body.fulfillment.type === 'string'
          ? body.fulfillment.type
              .trim()
              .toLowerCase()
          : '';

      if (
        fulfillmentType !== 'pickup' &&
        fulfillmentType !== 'delivery'
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Please choose pickup or delivery.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const orderNotes =
        typeof body.orderNotes === 'string'
          ? body.orderNotes.trim()
          : '';

      if (orderNotes.length > 1000) {
        return Response.json(
          {
            ok: false,
            error:
              'Order notes are too long.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const allowedFulfillmentDates =
        new Set([
          '2026-09-18',
          '2026-09-19'
        ]);

      const allowedPickupTimes =
        new Set([
          '12:00',
          '12:30',
          '13:00',
          '13:30',
          '14:00',
          '14:30',
          '15:00',
          '15:30',
          '16:00',
          '16:30',
          '17:00'
        ]);

      const allowedDeliveryWindows =
        new Set([
          '12-14',
          '14-16',
          '16-18'
        ]);

      let validatedFulfillment;

      if (fulfillmentType === 'pickup') {
        const pickupDate =
          typeof body.fulfillment.date === 'string'
            ? body.fulfillment.date
                .trim()
                .toLowerCase()
            : '';

        const pickupTime =
          typeof body.fulfillment.time === 'string'
            ? body.fulfillment.time.trim()
            : '';

        if (!allowedFulfillmentDates.has(pickupDate)) {
          return Response.json(
            {
              ok: false,
              error:
                'Please choose a valid pickup date.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (!allowedPickupTimes.has(pickupTime)) {
          return Response.json(
            {
              ok: false,
              error:
                'Please choose a valid pickup time.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        validatedFulfillment = {
          type: 'pickup',
          date: pickupDate,
          time: pickupTime
        };
      }

      if (fulfillmentType === 'delivery') {
        const deliveryAddress =
          typeof body.fulfillment.address === 'string'
            ? body.fulfillment.address.trim()
            : '';

        const deliveryCity =
          typeof body.fulfillment.city === 'string'
            ? body.fulfillment.city.trim()
            : '';

        const deliveryZip =
          typeof body.fulfillment.zip === 'string'
            ? body.fulfillment.zip.trim()
            : '';

        const deliveryDate =
          typeof body.fulfillment.date === 'string'
            ? body.fulfillment.date
                .trim()
                .toLowerCase()
            : '';

        const deliveryWindow =
          typeof body.fulfillment.window === 'string'
            ? body.fulfillment.window.trim()
            : '';

        const deliveryNotes =
          typeof body.fulfillment.notes === 'string'
            ? body.fulfillment.notes.trim()
            : '';

        if (
          deliveryAddress.length < 3 ||
          deliveryAddress.length > 200
        ) {
          return Response.json(
            {
              ok: false,
              error:
                'Please enter a valid delivery address.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (
          deliveryCity.length < 2 ||
          deliveryCity.length > 100
        ) {
          return Response.json(
            {
              ok: false,
              error:
                'Please enter a valid delivery city.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (!/^\d{5}$/.test(deliveryZip)) {
          return Response.json(
            {
              ok: false,
              error:
                'Please enter a valid 5-digit ZIP code.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (!allowedFulfillmentDates.has(deliveryDate)) {
          return Response.json(
            {
              ok: false,
              error:
                'Please choose a valid delivery date.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (!allowedDeliveryWindows.has(deliveryWindow)) {
          return Response.json(
            {
              ok: false,
              error:
                'Please choose a valid delivery window.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (deliveryNotes.length > 1000) {
          return Response.json(
            {
              ok: false,
              error:
                'Delivery notes are too long.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        validatedFulfillment = {
          type: 'delivery',
          address: deliveryAddress,
          city: deliveryCity,
          zip: deliveryZip,
          date: deliveryDate,
          window: deliveryWindow,
          notes: deliveryNotes
        };
      }


      /* =========================================
         PHASE 03D.2B — AUTHORITATIVE PACK SNAPSHOT
         Opt-in: disabled unless explicitly set in Worker environment.
         Snapshot is stored by the server when the hold is created;
         customer input never supplies pack prices or Square lines.
      ========================================== */
      let packCheckoutDetails = null;
      let packCheckoutSnapshot = null;
      let packCheckoutLine = null;
      try {
        const packReservation = await env.OBA_DB.prepare(`
          SELECT g.reservation_id, g.pack_size, g.pack_total_cents,
            g.individual_total_cents, g.planning_drop_id, g.selection_json
          FROM giraffe_pack_reservation_details AS g
          JOIN cart_reservations AS r ON r.reservation_id=g.reservation_id
          WHERE r.cart_id=? AND r.status='active'
            AND julianday(r.expires_at)>julianday('now')
          ORDER BY r.created_at DESC LIMIT 1
        `).bind(cartId).first();
        if (packReservation) {
          if (env.ENABLE_GIRAFFE_PACK_CHECKOUT !== 'true') {
            return Response.json({ok:false,packCheckoutPending:true,
              error:'Giraffe Pack payment is not enabled. Your card has not been charged.'},
              {status:409,headers:corsHeaders});
          }
          const snapshot=JSON.parse(packReservation.selection_json);
          if(snapshot?.multiPack) return Response.json({ok:false,packCheckoutPending:true,error:'Multiple-pack payment is not enabled. Your card has not been charged.'},{status:409,headers:corsHeaders});
          const sizes=GIRAFFE_PACK_RULES.sizes;
          const selection=sizes[packReservation.pack_size];
          if (!selection || !snapshot || snapshot.size!==packReservation.pack_size ||
              snapshot.planningDropId!==packReservation.planning_drop_id ||
              !Array.isArray(snapshot.items) || snapshot.items.length<1 || snapshot.items.length>13 ||
              !Array.isArray(snapshot.individualItems) || snapshot.individualItems.length>24 ||
              !Number.isSafeInteger(packReservation.pack_total_cents) ||
              packReservation.pack_total_cents<selection.baseCents ||
              packReservation.pack_total_cents>selection.baseCents+selection.quantity*GIRAFFE_PACK_RULES.specialtySurchargeCents ||
              !Number.isSafeInteger(packReservation.individual_total_cents) ||
              packReservation.individual_total_cents<0)
            throw new Error('Invalid Giraffe Pack reservation snapshot');
          let cookieCount=0;
          const unique=new Set();
          for (const item of snapshot.items) {
            if (!item || typeof item.productId!=='string' ||
                !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.productId) ||
                !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>13 ||
                unique.has(item.productId))
              throw new Error('Invalid Giraffe Pack flavor snapshot');
            unique.add(item.productId); cookieCount+=item.quantity;
          }
          if (cookieCount!==selection.quantity) throw new Error('Incorrect pack cookie count');
          packCheckoutDetails=packReservation;
          packCheckoutSnapshot=snapshot;
          packCheckoutLine={
            id:'giraffe-pack-'+snapshot.size,
            name:({lil:'Lil Giraffe',tall:'Tall Giraffe',feast:'Giraffe Feast'})[snapshot.size]+' Pack',
            quantity:1, unitPriceCents:packReservation.pack_total_cents,
            lineTotalCents:packReservation.pack_total_cents,
            flavorBreakdown:snapshot.items.map(i=>({id:i.productId,quantity:i.quantity}))
          };
        }
      } catch (error) {
        console.error('Pack checkout snapshot lookup failed',error);
        return Response.json({ok:false,error:'Could not safely verify this pack reservation. Your card has not been charged.'},
          {status:503,headers:corsHeaders});
      }

      /* =========================================
         CART VALIDATION
      ========================================== */

      if (
        !Array.isArray(body.items) ||
        (body.items.length === 0 && !packCheckoutDetails)
      ) {
        return Response.json(
          {
            ok: false,
            error: 'Your cart is empty.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }

      const validatedItems = [];

      let subtotalCents = 0;

      const checkoutSeenIds=new Set();
      for (const item of body.items) {
        const product =
          typeof item?.id==='string' && Object.hasOwn(COOKIE_CATALOG,item.id) && !checkoutSeenIds.has(item.id) ? COOKIE_CATALOG[item.id] : null;
        if(product)checkoutSeenIds.add(item.id);

        if (!product) {
          return Response.json(
            {
              ok: false,
              error:
                `Unknown product: ${item.id}`
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        if (
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > 24
        ) {
          return Response.json(
            {
              ok: false,
              error:
                `Invalid quantity for ${product.name}.`
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        const lineTotalCents =
          product.priceCents *
          item.quantity;

        subtotalCents +=
          lineTotalCents;

        validatedItems.push({
          id: item.id,
          name: product.name,
          quantity: item.quantity,
          unitPriceCents:
            product.priceCents,
          lineTotalCents
        });
      }

/* PHASE 03D.2B — Verify customer individual-cookie lines exactly match
 * the server-held snapshot. Pack is one Square line, not flat-priced cookies. */
if (packCheckoutDetails) {
  const expected = new Map();
  let expectedIndividualCents=0;
  for (const item of packCheckoutSnapshot.individualItems) {
    if (!item || typeof item.id!=='string' || expected.has(item.id) ||
        !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>24 ||
        !COOKIE_CATALOG[item.id])
      return Response.json({ok:false,error:'Invalid held individual-cookie selection.'},
        {status:409,headers:corsHeaders});
    expected.set(item.id,item.quantity);
    expectedIndividualCents+=COOKIE_CATALOG[item.id].priceCents*item.quantity;
  }
  if (expected.size!==validatedItems.length ||
      validatedItems.some(i=>expected.get(i.id)!==i.quantity) ||
      expectedIndividualCents!==Number(packCheckoutDetails.individual_total_cents))
    return Response.json({ok:false,reservationMismatch:true,
      error:'Your individual cookies no longer match your reserved pack. Your card has not been charged.'},
      {status:409,headers:corsHeaders});
  subtotalCents+=packCheckoutLine.lineTotalCents;
}
const squareChargeItems=packCheckoutLine ? [...validatedItems,packCheckoutLine] : validatedItems;

/* =========================================
   AUTHORITATIVE CART RESERVATION
========================================== */

/*
 * Checkout must be backed by an active,
 * unexpired server-side inventory reservation.
 *
 * The browser cart is not authoritative.
 * cartId only identifies which reservation
 * this checkout is claiming.
 */
let checkoutReservation;

try {

  /*
   * First expire any stale active reservation
   * belonging to this cart.
   */
  await env.OBA_DB
    .prepare(`
      UPDATE cart_reservations
      SET
        status = 'expired',
        updated_at = CURRENT_TIMESTAMP
      WHERE
        cart_id = ?
        AND status = 'active'
        AND julianday(expires_at) <= julianday('now')
    `)
    .bind(cartId)
    .run();


  /*
   * Now require a currently active,
   * unexpired reservation for this cart.
   */
  checkoutReservation =
    await env.OBA_DB
      .prepare(`
        SELECT
          reservation_id,
          cart_id,
          drop_id,
          status,
          expires_at,
          extension_count,
          checkout_protection_used

        FROM cart_reservations

        WHERE
          cart_id = ?
          AND status = 'active'
          AND julianday(expires_at) > julianday('now')

        ORDER BY created_at DESC
        LIMIT 1
      `)
      .bind(cartId)
      .first();

} catch (databaseError) {

  console.error(
    'Checkout reservation lookup failed.',
    {
      cartId,

      error:
        databaseError instanceof Error
          ? databaseError.message
          : String(databaseError)
    }
  );

  return Response.json(
    {
      ok: false,
      error:
        'We could not verify your cookie reservation. Your card has not been charged. Please try again.'
    },
    {
      status: 503,
      headers: corsHeaders
    }
  );
}


if (!checkoutReservation) {

  console.warn(
    'Checkout rejected without an active reservation.',
    {
      cartId
    }
  );

  return Response.json(
    {
      ok: false,

      error:
        'Your cookie hold has expired. Please check availability before paying.',

      reservationExpired: true
    },
    {
      status: 409,
      headers: corsHeaders
    }
  );
}

/* Cross-check the current active reservation against the pack snapshot
 * loaded earlier. A renewed or replaced hold must never inherit old pricing. */
try {
  const reservationPack=await env.OBA_DB.prepare(`SELECT reservation_id FROM giraffe_pack_reservation_details
    WHERE reservation_id=? LIMIT 1`).bind(checkoutReservation.reservation_id).first();
  if (Boolean(reservationPack)!==Boolean(packCheckoutDetails) ||
      (reservationPack && reservationPack.reservation_id!==packCheckoutDetails.reservation_id))
    return Response.json({ok:false,reservationMismatch:true,
      error:'Pack reservation changed. Your card has not been charged.'},
      {status:409,headers:corsHeaders});
}catch(error){console.error('Pack checkout guard unavailable',error);
  return Response.json({ok:false,error:'Could not verify checkout type. Your card has not been charged.'},
    {status:503,headers:corsHeaders});}

/* =========================================
   VERIFY RESERVED ITEMS MATCH CHECKOUT
========================================== */

/*
 * An active reservation is not enough.
 *
 * The exact products and quantities being
 * purchased must match the authoritative
 * reservation in D1.
 *
 * This prevents a browser/client from holding
 * one cart and submitting a different cart
 * directly to /checkout.
 */
let reservedItems;

try {

  const reservedItemsResult =
    await env.OBA_DB
      .prepare(`
        SELECT
          i.product_id,
          i.product_name,
          ri.quantity

        FROM cart_reservation_items AS ri

        INNER JOIN inventory_items AS i
          ON i.inventory_item_id =
            ri.inventory_item_id

        WHERE
          ri.reservation_id = ?

        ORDER BY
          i.product_id
      `)
      .bind(
        checkoutReservation.reservation_id
      )
      .all();

  reservedItems =
    reservedItemsResult.results ?? [];

} catch (databaseError) {

  console.error(
    'Checkout reservation items could not be loaded.',
    {
      cartId,
      reservationId:
        checkoutReservation.reservation_id,

      error:
        databaseError instanceof Error
          ? databaseError.message
          : String(databaseError)
    }
  );

  return Response.json(
    {
      ok: false,
      error:
        'We could not verify the cookies in your reservation. Your card has not been charged. Please try again.'
    },
    {
      status: 503,
      headers: corsHeaders
    }
  );
}


/*
 * Convert both representations into:
 *
 * product_id -> quantity
 *
 * and require an exact match.
 */
const reservedQuantityByProduct =
  new Map(
    reservedItems.map(item => [
      item.product_id,
      Number(item.quantity)
    ])
  );

const checkoutQuantityByProduct =
  new Map();

for (const item of validatedItems) {

  /*
   * Multiple checkout lines for the same product
   * are combined here before comparison.
   */
  checkoutQuantityByProduct.set(
    item.id,
    (
      checkoutQuantityByProduct.get(item.id) ?? 0
    ) + item.quantity
  );
}


if (packCheckoutSnapshot) {
  for (const item of packCheckoutSnapshot.items) {
    checkoutQuantityByProduct.set(item.productId,
      (checkoutQuantityByProduct.get(item.productId) ?? 0)+item.quantity);
  }
}

let reservationMatchesCheckout =
  reservedQuantityByProduct.size ===
  checkoutQuantityByProduct.size;

if (reservationMatchesCheckout) {

  for (
    const [productId, checkoutQuantity]
    of checkoutQuantityByProduct
  ) {

    if (
      reservedQuantityByProduct.get(productId) !==
      checkoutQuantity
    ) {
      reservationMatchesCheckout = false;
      break;
    }
  }
}


if (!reservationMatchesCheckout) {

  console.warn(
    'Checkout cart does not match authoritative reservation.',
    {
      cartId,
      reservationId:
        checkoutReservation.reservation_id
    }
  );

  return Response.json(
    {
      ok: false,

      error:
        'Your cart changed after your cookies were reserved. Please check availability again before paying.',

      reservationMismatch: true
    },
    {
      status: 409,
      headers: corsHeaders
    }
  );
}

      /* =========================================
         DELIVERY MINIMUM
      ========================================== */

      const totalCookieQuantity =
        validatedItems.reduce(
          (total, item) => total + item.quantity, 0
        ) + (packCheckoutSnapshot
          ? packCheckoutSnapshot.items.reduce((n,item)=>n+item.quantity,0)
          : 0);

      if (
        validatedFulfillment.type === 'delivery' &&
        totalCookieQuantity < 6
      ) {
        return Response.json(
          {
            ok: false,
            error:
              'Local delivery requires a minimum of 6 cookies.'
          },
          {
            status: 400,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
         AUTHORITATIVE DELIVERY QUOTE
      ========================================== */

      let deliveryFeeCents = 0;
      let deliveryDistanceMiles = null;
      let deliveryDistanceMeters = null;
      let deliveryDuration = null;

      if (validatedFulfillment.type === 'delivery') {
        const destination =
          `${validatedFulfillment.address}, ` +
          `${validatedFulfillment.city}, CA ` +
          `${validatedFulfillment.zip}`;

        const routesResponse =
          await fetch(
            'https://routes.googleapis.com/directions/v2:computeRoutes',
            {
              method: 'POST',

              headers: {
                'Content-Type':
                  'application/json',

                'X-Goog-Api-Key':
                  env.GOOGLE_MAPS_API_KEY,

                'X-Goog-FieldMask':
                  'routes.distanceMeters,routes.duration'
              },

              body: JSON.stringify({
                origin: {
                  address:
                    DELIVERY_ORIGIN
                },

                destination: {
                  address:
                    destination
                },

                travelMode:
                  'DRIVE',

                routingPreference:
                  'TRAFFIC_UNAWARE'
              })
            }
          );

        const routesData =
          await routesResponse.json();

        if (!routesResponse.ok) {
          console.error(
            'Google Routes checkout error:',
            routesData
          );

          return Response.json(
            {
              ok: false,
              error:
                'We could not verify this delivery address. Please try again.'
            },
            {
              status: 502,
              headers: corsHeaders
            }
          );
        }

        const route =
          routesData.routes?.[0];

        if (
          !route ||
          !Number.isFinite(
            route.distanceMeters
          ) ||
          route.distanceMeters < 0
        ) {
          return Response.json(
            {
              ok: false,
              error:
                'We could not find a driving route to this delivery address.'
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        deliveryDistanceMeters =
          route.distanceMeters;

        deliveryDuration =
          route.duration ?? null;

        deliveryDistanceMiles =
          deliveryDistanceMeters /
          METERS_PER_MILE;

        if (
          deliveryDistanceMiles >
          MAX_DELIVERY_MILES
        ) {
          return Response.json(
            {
              ok: false,

              error:
                `Local delivery is currently available within ${MAX_DELIVERY_MILES} driving miles.`
            },
            {
              status: 400,
              headers: corsHeaders
            }
          );
        }

        deliveryFeeCents =
          DELIVERY_BASE_FEE_CENTS;

        if (
          deliveryDistanceMiles >
          DELIVERY_BASE_MILES
        ) {
          const additionalMiles =
            deliveryDistanceMiles -
            DELIVERY_BASE_MILES;

          deliveryFeeCents +=
            Math.round(
              additionalMiles *
              DELIVERY_PER_MILE_CENTS
            );
        }
      }


      /* =========================================
         CHECKOUT REQUEST FINGERPRINT
      ========================================== */

      const fingerprintPayload = {
        customer: {
          firstName:
            validatedCustomer.firstName,
          lastName:
            validatedCustomer.lastName,
          email:
            validatedCustomer.email,
          phone:
            validatedCustomer.phone
        },

        fulfillment:
          validatedFulfillment,

        packReservationId: packCheckoutDetails?.reservation_id ?? null,
        packSelection: packCheckoutSnapshot?.items ?? null,
        items:
          validatedItems
            .map(item => ({
              id: item.id,
              quantity: item.quantity
            }))
            .sort(
              (a, b) =>
                a.id.localeCompare(b.id)
            ),

        orderNotes,

        subtotalCents
      };

      const fingerprintInput =
        JSON.stringify(fingerprintPayload);

      const fingerprintBuffer =
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(
            fingerprintInput
          )
        );

      const requestFingerprint =
        Array.from(
          new Uint8Array(fingerprintBuffer)
        )
          .map(
            byte =>
              byte
                .toString(16)
                .padStart(2, '0')
          )
          .join('');


      /* =========================================
         GENERAL CHECKOUT ATTEMPT RECORD
      ========================================== */

      let existingCheckoutAttempt = null;

      try {
        const checkoutAttemptInsert =
          await env.OBA_DB
            .prepare(`
              INSERT OR IGNORE INTO checkout_attempts (
                checkout_attempt_id,
                fulfillment_type,
                payment_status,
                checkout_status,
                subtotal_cents,
                request_fingerprint
              )
              VALUES (?, ?, ?, ?, ?, ?)
            `)
            .bind(
              checkoutAttemptId,
              validatedFulfillment.type,
              'pending',
              'awaiting_order',
              subtotalCents,
              requestFingerprint
            )
            .run();

        if (
          checkoutAttemptInsert.meta?.changes === 0
        ) {
          existingCheckoutAttempt =
            await env.OBA_DB
              .prepare(`
                SELECT
                  checkout_attempt_id,
                  fulfillment_type,
                  square_order_id,
                  square_payment_id,
                  payment_status,
                  checkout_status,
                  subtotal_cents,
                  total_cents,
                  request_fingerprint
                FROM checkout_attempts
                WHERE checkout_attempt_id = ?
                LIMIT 1
              `)
              .bind(checkoutAttemptId)
              .first();

          if (!existingCheckoutAttempt) {
            throw new Error(
              'Checkout attempt was not created or found.'
            );
          }

          if (
            !existingCheckoutAttempt.request_fingerprint ||
            existingCheckoutAttempt.request_fingerprint !==
              requestFingerprint
          ) {
            console.warn(
              'Rejected changed checkout using existing attempt ID.',
              {
                checkoutAttemptId:
                  existingCheckoutAttempt.checkout_attempt_id,
                fulfillmentType:
                  existingCheckoutAttempt.fulfillment_type
              }
            );

            return Response.json(
              {
                ok: false,
                error:
                  'Your checkout details changed. Please start a new checkout attempt.',
                checkoutChanged: true
              },
              {
                status: 409,
                headers: corsHeaders
              }
            );
          }

          if (
            !Number.isInteger(
              existingCheckoutAttempt.subtotal_cents
            ) ||
            existingCheckoutAttempt.subtotal_cents !==
              subtotalCents
          ) {
            console.warn(
              'Rejected checkout with mismatched stored subtotal.',
              {
                checkoutAttemptId:
                  existingCheckoutAttempt.checkout_attempt_id,
                fulfillmentType:
                  existingCheckoutAttempt.fulfillment_type
              }
            );

            return Response.json(
              {
                ok: false,
                error:
                  'Your checkout total changed. Please start a new checkout attempt.',
                checkoutChanged: true
              },
              {
                status: 409,
                headers: corsHeaders
              }
            );
          }

          console.log(
            'Existing checkout attempt found.',
            {
              checkoutAttemptId:
                existingCheckoutAttempt.checkout_attempt_id,
              fulfillmentType:
                existingCheckoutAttempt.fulfillment_type,
              squareOrderId:
                existingCheckoutAttempt.square_order_id,
              squarePaymentId:
                existingCheckoutAttempt.square_payment_id,
              paymentStatus:
                existingCheckoutAttempt.payment_status,
              checkoutStatus:
                existingCheckoutAttempt.checkout_status
            }
          );
        }

      } catch (databaseError) {
        console.error(
          'Checkout attempt could not be prepared before Square.',
          {
            checkoutAttemptId,

            error:
              databaseError instanceof Error
                ? databaseError.message
                : String(databaseError)
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'We could not safely prepare your checkout. Your card has not been charged. Please try again.'
          },
          {
            status: 503,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
         UNIFIED CHECKOUT RETRY GUARDS
      ========================================== */

      if (
        existingCheckoutAttempt &&
        existingCheckoutAttempt.payment_status ===
          'COMPLETED' &&
        existingCheckoutAttempt.square_order_id &&
        existingCheckoutAttempt.square_payment_id
      ) {
        console.log(
          'Returning existing completed checkout.',
          {
            checkoutAttemptId:
              existingCheckoutAttempt.checkout_attempt_id,
            fulfillmentType:
              existingCheckoutAttempt.fulfillment_type,
            squareOrderId:
              existingCheckoutAttempt.square_order_id,
            squarePaymentId:
              existingCheckoutAttempt.square_payment_id
          }
        );

        return Response.json(
          {
            ok: true,
            message:
              'This checkout was already completed.',
            items: squareChargeItems,
            subtotalCents,
            orderId:
              existingCheckoutAttempt.square_order_id,
            squareTotalCents:
              existingCheckoutAttempt.total_cents,
            paymentProcessed: true,
            paymentId:
              existingCheckoutAttempt.square_payment_id,
            paymentStatus:
              'COMPLETED',
            receiptUrl: null,
            recoveredCheckout: true,
            inventoryReconciled: existingCheckoutAttempt.checkout_status === 'completed',
            inventoryReviewRequired: existingCheckoutAttempt.checkout_status !== 'completed'
          },
          {
            headers: corsHeaders
          }
        );
      }

      if (
        existingCheckoutAttempt &&
        existingCheckoutAttempt.checkout_status ===
          'order_created' &&
        existingCheckoutAttempt.square_order_id &&
        !existingCheckoutAttempt.square_payment_id &&
        existingCheckoutAttempt.payment_status ===
          'pending'
      ) {
        console.warn(
          'Blocked retry for checkout with existing Square order.',
          {
            checkoutAttemptId:
              existingCheckoutAttempt.checkout_attempt_id,
            fulfillmentType:
              existingCheckoutAttempt.fulfillment_type,
            squareOrderId:
              existingCheckoutAttempt.square_order_id
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'Your order was started but the payment was not completed. Please wait a moment before trying again.',
            paymentPending: true,
            orderId:
              existingCheckoutAttempt.square_order_id
          },
          {
            status: 409,
            headers: corsHeaders
          }
        );
      }

      if (
        existingCheckoutAttempt &&
        (
          existingCheckoutAttempt.square_payment_id ||
          existingCheckoutAttempt.payment_status !==
            'pending' ||
          existingCheckoutAttempt.checkout_status ===
            'payment_updated'
        )
      ) {
        console.warn(
          'Blocked ambiguous checkout payment retry.',
          {
            checkoutAttemptId:
              existingCheckoutAttempt.checkout_attempt_id,
            fulfillmentType:
              existingCheckoutAttempt.fulfillment_type,
            squareOrderId:
              existingCheckoutAttempt.square_order_id,
            squarePaymentId:
              existingCheckoutAttempt.square_payment_id,
            paymentStatus:
              existingCheckoutAttempt.payment_status,
            checkoutStatus:
              existingCheckoutAttempt.checkout_status
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'This payment is still being confirmed. Please do not submit another payment yet.',
            paymentPending: true,
            orderId:
              existingCheckoutAttempt.square_order_id ??
              null
          },
          {
            status: 409,
            headers: corsHeaders
          }
        );
      }

/* =========================================
   BIND RESERVATION TO CHECKOUT ATTEMPT
========================================== */

/*
 * The authoritative inventory reservation must
 * now belong to this exact checkout attempt.
 *
 * Allowed states:
 *
 * 1. reservation has never been attached:
 *      checkout_attempt_id IS NULL
 *
 * 2. reservation is already attached to this
 *    same checkout attempt:
 *      checkout_attempt_id = checkoutAttemptId
 *
 * A reservation attached to a DIFFERENT checkout
 * attempt must never be reassigned here.
 */
try {

  const reservationCheckoutBind =
    await env.OBA_DB
      .prepare(`
        UPDATE cart_reservations

        SET
          checkout_attempt_id = ?,
          updated_at = CURRENT_TIMESTAMP

        WHERE
          reservation_id = ?
          AND cart_id = ?
          AND status = 'active'
          AND julianday(expires_at) > julianday('now')
          AND (
            checkout_attempt_id IS NULL
            OR checkout_attempt_id = ?
          )
      `)
      .bind(
        checkoutAttemptId,
        checkoutReservation.reservation_id,
        cartId,
        checkoutAttemptId
      )
      .run();


  /*
   * Do not rely solely on meta.changes.
   *
   * An idempotent retry may already have the
   * correct checkout_attempt_id stored.
   *
   * Read the authoritative row back and verify
   * the relationship explicitly.
   */
  const boundReservation =
    await env.OBA_DB
      .prepare(`
        SELECT
          reservation_id,
          cart_id,
          drop_id,
          status,
          expires_at,
          checkout_attempt_id,
          square_order_id

        FROM cart_reservations

        WHERE
          reservation_id = ?
          AND cart_id = ?

        LIMIT 1
      `)
      .bind(
        checkoutReservation.reservation_id,
        cartId
      )
      .first();


  if (
    !boundReservation ||
    boundReservation.status !== 'active' ||
    !boundReservation.expires_at ||
    Date.parse(
      boundReservation.expires_at
    ) <= Date.now() ||
    boundReservation.checkout_attempt_id !==
      checkoutAttemptId
  ) {

    console.warn(
      'Checkout reservation could not be bound to checkout attempt.',
      {
        cartId,

        reservationId:
          checkoutReservation.reservation_id,

        checkoutAttemptId,

        storedCheckoutAttemptId:
          boundReservation
            ?.checkout_attempt_id ??
          null
      }
    );

    return Response.json(
      {
        ok: false,

        error:
          'Your cookie reservation could not be secured for this checkout. Please check availability and try again.',

        reservationCheckoutConflict: true
      },
      {
        status: 409,
        headers: corsHeaders
      }
    );
  }


  /*
   * Keep the verified authoritative row available
   * for the later Square-order linkage step.
   */
  checkoutReservation =
    boundReservation;


} catch (databaseError) {

  console.error(
    'Checkout reservation could not be linked to checkout attempt.',
    {
      cartId,

      reservationId:
        checkoutReservation.reservation_id,

      checkoutAttemptId,

      error:
        databaseError instanceof Error
          ? databaseError.message
          : String(databaseError)
    }
  );

  return Response.json(
    {
      ok: false,

      error:
        'We could not safely secure your cookie reservation for checkout. Your card has not been charged. Please try again.'
    },
    {
      status: 503,
      headers: corsHeaders
    }
  );
}

      /* =========================================
         ATOMIC CHECKOUT OWNERSHIP
      ========================================== */

      try {
        const checkoutClaim =
          await env.OBA_DB
            .prepare(`
              UPDATE checkout_attempts
              SET
                checkout_status = ?,
                updated_at = CURRENT_TIMESTAMP
              WHERE
                checkout_attempt_id = ?
                AND checkout_status = ?
                AND payment_status = ?
                AND square_order_id IS NULL
                AND square_payment_id IS NULL
                AND request_fingerprint = ?
            `)
            .bind(
              'creating_order',
              checkoutAttemptId,
              'awaiting_order',
              'pending',
              requestFingerprint
            )
            .run();

        if (checkoutClaim.meta?.changes !== 1) {
          console.warn(
            'Checkout attempt is already being processed.',
            {
              checkoutAttemptId,
              fulfillmentType:
                validatedFulfillment.type
            }
          );

          return Response.json(
            {
              ok: false,
              error:
                'Your checkout is already being processed. Please wait a moment.',
              paymentPending: true
            },
            {
              status: 409,
              headers: corsHeaders
            }
          );
        }

      } catch (databaseError) {
        console.error(
          'Checkout attempt could not be claimed before Square.',
          {
            checkoutAttemptId,

            error:
              databaseError instanceof Error
                ? databaseError.message
                : String(databaseError)
          }
        );

        return Response.json(
          {
            ok: false,
            error:
              'We could not safely start your checkout. Your card has not been charged. Please try again.'
          },
          {
            status: 503,
            headers: corsHeaders
          }
        );
      }


      /* =========================================
         DELIVERY CHECKOUT RECOVERY RECORD
      ========================================== */

      let deliveryCheckoutId = null;
      let existingDeliveryRecovery = null;

      if (validatedFulfillment.type === 'delivery') {
        deliveryCheckoutId =
          checkoutAttemptId;

        try {
          const recoveryInsert =
            await env.OBA_DB
              .prepare(`
                INSERT OR IGNORE INTO delivery_checkout_recovery (
                  checkout_id,
                  recipient_first_name,
                  recipient_last_name,
                  email,
                  phone,
                  address,
                  city,
                  zip,
                  delivery_date,
                  delivery_window,
                  delivery_notes,
                  order_notes,
                  delivery_fee_cents,
                  distance_meters,
                  distance_miles,
                  route_duration,
                  payment_status,
                  recovery_status
                )
                VALUES (
                  ?, ?, ?, ?, ?, ?, ?, ?, ?,
                  ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
              `)
              .bind(
                deliveryCheckoutId,
                validatedCustomer.firstName,
                validatedCustomer.lastName,
                validatedCustomer.email,
                validatedCustomer.phone,
                validatedFulfillment.address,
                validatedFulfillment.city,
                validatedFulfillment.zip,
                validatedFulfillment.date,
                validatedFulfillment.window,
                validatedFulfillment.notes,
                orderNotes,
                deliveryFeeCents,
                deliveryDistanceMeters,
                Number(
                  deliveryDistanceMiles.toFixed(2)
                ),
                deliveryDuration,
                'pending',
                'awaiting_payment'
              )
              .run();

          if (recoveryInsert.meta?.changes === 0) {
            existingDeliveryRecovery =
              await env.OBA_DB
                .prepare(`
                  SELECT
                    checkout_id,
                    square_order_id,
                    square_payment_id,
                    payment_status,
                    recovery_status,
                    delivery_fee_cents,
                    distance_meters,
                    distance_miles,
                    route_duration
                  FROM delivery_checkout_recovery
                  WHERE checkout_id = ?
                  LIMIT 1
                `)
                .bind(deliveryCheckoutId)
                .first();

            if (!existingDeliveryRecovery) {
              throw new Error(
                'Recovery record was not created or found.'
              );
            }

            if (
              !Number.isInteger(
                existingDeliveryRecovery.delivery_fee_cents
              ) ||
              existingDeliveryRecovery.delivery_fee_cents < 0 ||
              !Number.isFinite(
                existingDeliveryRecovery.distance_meters
              ) ||
              existingDeliveryRecovery.distance_meters < 0 ||
              !Number.isFinite(
                existingDeliveryRecovery.distance_miles
              ) ||
              existingDeliveryRecovery.distance_miles < 0
            ) {
              throw new Error(
                'Existing delivery recovery snapshot is invalid.'
              );
            }

            deliveryFeeCents =
              existingDeliveryRecovery.delivery_fee_cents;

            deliveryDistanceMeters =
              existingDeliveryRecovery.distance_meters;

            deliveryDistanceMiles =
              existingDeliveryRecovery.distance_miles;

            deliveryDuration =
              existingDeliveryRecovery.route_duration;

            console.log(
              'Existing delivery checkout recovery record found.',
              {
                checkoutId:
                  existingDeliveryRecovery.checkout_id,
                squareOrderId:
                  existingDeliveryRecovery.square_order_id,
                squarePaymentId:
                  existingDeliveryRecovery.square_payment_id,
                paymentStatus:
                  existingDeliveryRecovery.payment_status,
                recoveryStatus:
                  existingDeliveryRecovery.recovery_status
              }
            );
          }

        } catch (databaseError) {
          try {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND square_order_id IS NULL
                  AND square_payment_id IS NULL
              `)
              .bind(
                'awaiting_order',
                checkoutAttemptId,
                'creating_order'
              )
              .run();

          } catch (releaseError) {
            console.error(
              'Checkout ownership could not be released after delivery preparation failure.',
              {
                checkoutAttemptId,

                error:
                  releaseError instanceof Error
                    ? releaseError.message
                    : String(releaseError)
              }
            );
          }

          console.error(
            'Delivery recovery record could not be created before payment.',
            {
              checkoutId:
                deliveryCheckoutId,

              error:
                databaseError instanceof Error
                  ? databaseError.message
                  : String(databaseError)
            }
          );

          return Response.json(
            {
              ok: false,
              error:
                'We could not safely prepare this delivery order. Your card has not been charged. Please try again.'
            },
            {
              status: 503,
              headers: corsHeaders
            }
          );
        }
      }


      /* =========================================
         SQUARE PICKUP FULFILLMENT
      ========================================== */

      let squareFulfillments = [];

      if (validatedFulfillment.type === 'pickup') {
        const squarePickupAt =
          `${validatedFulfillment.date}T${validatedFulfillment.time}:00-07:00`;

        squareFulfillments = [
          {
            type: 'PICKUP',
            state: 'PROPOSED',

            pickup_details: {
              schedule_type:
                'SCHEDULED',

              pickup_at:
                squarePickupAt,

              recipient: {
                display_name:
                  `${validatedCustomer.firstName} ${validatedCustomer.lastName}`,

                email_address:
                  validatedCustomer.email,

                phone_number:
                  validatedCustomer.phone
              }
            }
          }
        ];
      }


      /* =========================================
         SQUARE ORDER + PAYMENT
      ========================================== */

      let squareCheckoutPhase =
        'creating_order_request';

      let activeSquareOrderId = null;

      try {

        const squareOrderResponse =
          await fetch(
            'https://connect.squareupsandbox.com/v2/orders',
            {
              method: 'POST',

              headers: {
                'Square-Version':
                  '2026-01-22',

                'Authorization':
                  `Bearer ${env.SQUARE_ACCESS_TOKEN}`,

                'Content-Type':
                  'application/json'
              },

              body: JSON.stringify({
                idempotency_key:
                  `order-${checkoutAttemptId}`,

                order: {
                  location_id:
                    env.SQUARE_LOCATION_ID,

                  line_items:
                    squareChargeItems.map(item => ({
                      name: item.name,

                      quantity:
                        String(item.quantity),

                      base_price_money: {
                        amount:
                          item.unitPriceCents,

                        currency: 'USD'
                      }
                    })),

                  ...(validatedFulfillment.type === 'delivery'
                    ? {
                        service_charges: [
                          {
                            name:
                              'Local Delivery',

                            scope:
                              'ORDER',

                            amount_money: {
                              amount:
                                deliveryFeeCents,

                              currency:
                                'USD'
                            },

                            calculation_phase:
                              'TOTAL_PHASE',

                            taxable:
                              false
                          }
                        ]
                      }
                    : {}),

                  ...(squareFulfillments.length > 0
                    ? {
                        fulfillments:
                          squareFulfillments
                      }
                    : {})
                }
              })
            }
          );

        const squareOrderData =
          await squareOrderResponse.json();

        if (!squareOrderResponse.ok) {
          try {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND square_order_id IS NULL
                  AND square_payment_id IS NULL
              `)
              .bind(
                'awaiting_order',
                checkoutAttemptId,
                'creating_order'
              )
              .run();

          } catch (releaseError) {
            console.error(
              'Checkout ownership could not be released after Square order rejection.',
              {
                checkoutAttemptId,

                error:
                  releaseError instanceof Error
                    ? releaseError.message
                    : String(releaseError)
              }
            );
          }

          return Response.json(
            {
              ok: false,
              error:
                'Square could not create the order.',

              squareStatus:
                squareOrderResponse.status,

              squareErrors:
                squareOrderData.errors ?? []
            },
            {
              status: 502,
              headers: corsHeaders
            }
          );
        }

        const squareOrderId =
          squareOrderData.order?.id;

        const squareTotalCents =
          squareOrderData.order
            ?.total_money?.amount;

        if (
          !squareOrderId ||
          !Number.isInteger(
            squareTotalCents
          )
        ) {
          try {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND square_payment_id IS NULL
              `)
              .bind(
                'order_response_ambiguous',
                checkoutAttemptId,
                'creating_order'
              )
              .run();

          } catch (databaseError) {
            console.error(
              'Checkout attempt could not be marked ambiguous after incomplete Square order response.',
              {
                checkoutAttemptId,

                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );
          }

          return Response.json(
            {
              ok: false,
              error:
                'Square created the order but returned incomplete order data.'
            },
            {
              status: 502,
              headers: corsHeaders
            }
          );
        }

        activeSquareOrderId =
          squareOrderId;

        squareCheckoutPhase =
          'linking_order';


        /* =========================================
           ATTACH SQUARE ORDER TO CHECKOUT ATTEMPT
        ========================================== */

        try {
          const checkoutOrderUpdate =
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  square_order_id = ?,
                  total_cents = ?,
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id IS NULL
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                squareOrderId,
                squareTotalCents,
                'order_created',
                checkoutAttemptId,
                'creating_order',
                'pending',
                requestFingerprint
              )
              .run();

          if (
            checkoutOrderUpdate.meta?.changes !== 1
          ) {
            throw new Error(
              'Checkout attempt order link was not updated.'
            );
          }

        } catch (databaseError) {
          console.error(
            'Square order was created but checkout attempt could not be linked before payment.',
            {
              checkoutAttemptId,
              squareOrderId,

              error:
                databaseError instanceof Error
                  ? databaseError.message
                  : String(databaseError)
            }
          );

          return Response.json(
            {
              ok: false,
              error:
                'We could not safely prepare your payment. Your card has not been charged. Please try again.',
              orderId:
                squareOrderId
            },
            {
              status: 503,
              headers: corsHeaders
            }
          );
        }

/* =========================================
   ATTACH SQUARE ORDER TO CART RESERVATION
========================================== */

/*
 * The reservation is already bound to this
 * checkoutAttemptId.
 *
 * Now permanently associate the same reservation
 * with the Square order that was created for
 * this checkout.
 *
 * This linkage is required before payment so a
 * confirmed Square payment can later convert the
 * exact reservation into sold inventory.
 */
try {

  await env.OBA_DB
    .prepare(`
      UPDATE cart_reservations

      SET
        square_order_id = ?,
        updated_at = CURRENT_TIMESTAMP

      WHERE
        reservation_id = ?
        AND cart_id = ?
        AND status = 'active'
        AND checkout_attempt_id = ?
        AND (
          square_order_id IS NULL
          OR square_order_id = ?
        )
    `)
    .bind(
      squareOrderId,
      checkoutReservation.reservation_id,
      cartId,
      checkoutAttemptId,
      squareOrderId
    )
    .run();


  /*
   * Read the reservation back rather than relying
   * only on meta.changes.
   *
   * This makes the operation idempotent if the
   * correct Square order was already attached.
   */
  const orderLinkedReservation =
    await env.OBA_DB
      .prepare(`
        SELECT
          reservation_id,
          cart_id,
          drop_id,
          status,
          checkout_attempt_id,
          square_order_id

        FROM cart_reservations

        WHERE
          reservation_id = ?
          AND cart_id = ?

        LIMIT 1
      `)
      .bind(
        checkoutReservation.reservation_id,
        cartId
      )
      .first();


  if (
    !orderLinkedReservation ||
    orderLinkedReservation.status !== 'active' ||
    orderLinkedReservation.checkout_attempt_id !==
      checkoutAttemptId ||
    orderLinkedReservation.square_order_id !==
      squareOrderId
  ) {
    throw new Error(
      'Cart reservation Square order link could not be verified.'
    );
  }


  /*
   * Keep the newest authoritative reservation
   * state available for the payment/conversion
   * stages that follow.
   */
  checkoutReservation =
    orderLinkedReservation;


} catch (databaseError) {

  console.error(
    'Square order was created but cart reservation could not be linked before payment.',
    {
      cartId,

      reservationId:
        checkoutReservation.reservation_id,

      checkoutAttemptId,

      squareOrderId,

      error:
        databaseError instanceof Error
          ? databaseError.message
          : String(databaseError)
    }
  );

  return Response.json(
    {
      ok: false,

      error:
        'We could not safely link your cookie reservation to the order. Your card has not been charged. Please try again.',

      orderId:
        squareOrderId
    },
    {
      status: 503,
      headers: corsHeaders
    }
  );
}

        /* =========================================
           ATTACH SQUARE ORDER TO RECOVERY RECORD
        ========================================== */

        if (
          validatedFulfillment.type === 'delivery' &&
          deliveryCheckoutId
        ) {
          try {
            const recoveryOrderUpdate =
              await env.OBA_DB
                .prepare(`
                  UPDATE delivery_checkout_recovery

                  SET
                    square_order_id = ?,
                    recovery_status = ?,
                    updated_at = CURRENT_TIMESTAMP

                  WHERE
                    checkout_id = ?
                    AND square_order_id IS NULL
                    AND square_payment_id IS NULL
                    AND payment_status = ?
                `)
                .bind(
                  squareOrderId,
                  'order_created',
                  deliveryCheckoutId,
                  'pending'
                )
                .run();

            if (
              recoveryOrderUpdate.meta?.changes !== 1
            ) {
              throw new Error(
                'Delivery recovery order link was not updated.'
              );
            }

          } catch (databaseError) {
            console.error(
              'Square order was created but recovery record could not be linked before payment.',
              {
                checkoutId:
                  deliveryCheckoutId,

                squareOrderId,

                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );

            return Response.json(
              {
                ok: false,

                error:
                  'We could not safely prepare this delivery payment. Your card has not been charged. Please try again.',

                orderId:
                  squareOrderId
              },
              {
                status: 503,
                headers: corsHeaders
              }
            );
          }
        }


        /* =========================================
           PAID-INVENTORY SAFETY GATE

           D1 may contain legacy holds accepted before
           Online-allocation guards were installed.
           Recheck the exact reservation against the
           remaining Online allocation before requesting
           ANY Square payment. Never substitute Kitchen
           or total physical stock for Online stock.

           This is defense in depth, not a substitute for
           atomic reservation triggers in production.
        ========================================== */
        try {
          const stockAudit = await env.OBA_DB.prepare(`
            SELECT
              ri.inventory_item_id AS inventoryItemId,
              i.product_name AS productName,
              SUM(ri.quantity) AS requiredQuantity,
              COALESCE((
                SELECT SUM(a.quantity_allocated)
                FROM inventory_allocations a
                JOIN inventory_locations l ON l.location_id = a.location_id
                WHERE a.inventory_item_id = ri.inventory_item_id
                  AND a.status = 'active'
                  AND l.status = 'active'
                  AND l.location_type = 'online'
              ), 0) AS onlineRemaining,
              COALESCE((
                SELECT SUM(otherRi.quantity)
                FROM cart_reservation_items otherRi
                JOIN cart_reservations otherR ON otherR.reservation_id = otherRi.reservation_id
                WHERE otherRi.inventory_item_id = ri.inventory_item_id
                  AND otherR.status = 'active'
                  AND julianday(otherR.expires_at) > julianday('now')
              ), 0) AS activeHeldQuantity
            FROM cart_reservation_items ri
            JOIN inventory_items i ON i.inventory_item_id = ri.inventory_item_id
            WHERE ri.reservation_id = ? AND i.drop_id = ? AND i.status = 'active'
            GROUP BY ri.inventory_item_id, i.product_name
          `).bind(checkoutReservation.reservation_id, checkoutReservation.drop_id).all();

          const auditItems = stockAudit.results ?? [];
          const mismatches = auditItems.filter(item =>
            !Number.isInteger(Number(item.requiredQuantity)) ||
            Number(item.requiredQuantity) < 1 ||
            Number(item.onlineRemaining) < Number(item.requiredQuantity) ||
            Number(item.onlineRemaining) < Number(item.activeHeldQuantity)
          );
          if (!auditItems.length || mismatches.length) {
            console.error('Checkout blocked: reservation cannot be fulfilled from Online stock.', {
              reservationId: checkoutReservation.reservation_id,
              checkoutAttemptId,
              mismatches
            });
            return Response.json({
              ok: false,
              error: 'Online inventory cannot fulfill this reserved batch. No payment was requested. Please contact OBA Cookies before retrying.',
              reservationStockMismatch: true
            }, { status: 409, headers: corsHeaders });
          }
        } catch (stockAuditError) {
          console.error('Checkout blocked: Online inventory verification failed.', {
            reservationId: checkoutReservation.reservation_id,
            error: stockAuditError instanceof Error ? stockAuditError.message : String(stockAuditError)
          });
          return Response.json({
            ok: false,
            error: 'Inventory verification is temporarily unavailable. No payment was requested.'
          }, { status: 503, headers: corsHeaders });
        }

        /* =========================================
           CREATE SQUARE PAYMENT
        ========================================== */

        squareCheckoutPhase =
          'creating_payment_request';

        const squarePaymentResponse =
          await fetch(
            'https://connect.squareupsandbox.com/v2/payments',
            {
              method: 'POST',

              headers: {
                'Square-Version':
                  '2026-01-22',

                'Authorization':
                  `Bearer ${env.SQUARE_ACCESS_TOKEN}`,

                'Content-Type':
                  'application/json'
              },

              body: JSON.stringify({
                source_id:
                  body.sourceId.trim(),

                idempotency_key:
                  checkoutAttemptId,

                amount_money: {
                  amount:
                    squareTotalCents,

                  currency: 'USD'
                },

                order_id:
                  squareOrderId,

                location_id:
                  env.SQUARE_LOCATION_ID,

                buyer_email_address:
                  validatedCustomer.email,

                buyer_phone_number:
                  validatedCustomer.phone,

                autocomplete: true
              })
            }
          );

        const squarePaymentData =
          await squarePaymentResponse.json();

        if (!squarePaymentResponse.ok) {
          try {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  payment_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id = ?
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                'payment_rejected',
                'FAILED',
                checkoutAttemptId,
                'order_created',
                'pending',
                squareOrderId,
                requestFingerprint
              )
              .run();

          } catch (databaseError) {
            console.error(
              'Checkout attempt could not be marked after Square payment rejection.',
              {
                checkoutAttemptId,
                squareOrderId,

                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );
          }

          return Response.json(
            {
              ok: false,

              error:
                'Square could not process the payment.',

              paymentStatus:
                'FAILED',

              retryableWithNewAttempt:
                true,

              orderId:
                squareOrderId,

              squareStatus:
                squarePaymentResponse.status,

              squareErrors:
                squarePaymentData.errors ?? []
            },
            {
              status: 502,
              headers: corsHeaders
            }
          );
        }


        /* =========================================
           ATTACH SQUARE PAYMENT TO CHECKOUT ATTEMPT
        ========================================== */

        const squarePaymentId =
          squarePaymentData.payment?.id ?? null;

        const squarePaymentStatus =
          squarePaymentData.payment?.status ?? null;

        if (
          !squarePaymentId ||
          !squarePaymentStatus
        ) {
          try {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id = ?
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                'payment_response_ambiguous',
                checkoutAttemptId,
                'order_created',
                'pending',
                squareOrderId,
                requestFingerprint
              )
              .run();

          } catch (databaseError) {
            console.error(
              'Checkout attempt could not be marked ambiguous after incomplete Square payment response.',
              {
                checkoutAttemptId,
                squareOrderId,

                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );
          }

          return Response.json(
            {
              ok: false,
              error:
                'Your payment was submitted but its final status could not be confirmed. Please do not submit another payment yet.',
              paymentPending: true,
              orderId:
                squareOrderId
            },
            {
              status: 409,
              headers: corsHeaders
            }
          );
        }

        squareCheckoutPhase =
          'payment_received';

        try {
          const checkoutPaymentUpdate =
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  square_payment_id = ?,
                  payment_status = ?,
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id = ?
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                squarePaymentId,
                squarePaymentStatus,
                squarePaymentStatus === 'COMPLETED'
                  ? 'payment_completed_inventory_pending'
                  : 'payment_updated',
                checkoutAttemptId,
                'order_created',
                'pending',
                squareOrderId,
                requestFingerprint
              )
              .run();

          if (
            checkoutPaymentUpdate.meta?.changes !== 1
          ) {
            throw new Error(
              'Checkout attempt payment state was not updated.'
            );
          }

        } catch (databaseError) {
          console.error(
            'CRITICAL: Square payment succeeded but checkout attempt could not be updated.',
            {
              checkoutAttemptId,
              squareOrderId,
              squarePaymentId,
              paymentStatus:
                squarePaymentStatus,

              error:
                databaseError instanceof Error
                  ? databaseError.message
                  : String(databaseError)
            }
          );
        }

/* =========================================
   CONVERT PAID RESERVATION TO SOLD INVENTORY
========================================== */

/*
 * Inventory becomes permanently sold ONLY after
 * Square has confirmed the payment COMPLETED.
 *
 * The reservation itself is the idempotency guard:
 *
 * active    -> inventory has not been committed
 * converted -> inventory was already committed
 *
 * The inventory increments and reservation status
 * change execute in one D1 batch.
 */
if (squarePaymentStatus === 'COMPLETED') {

  try {

    /*
     * Read the exact reservation linked to this
     * checkout attempt and Square order.
     */
    const paidReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            cart_id,
            drop_id,
            status,
            checkout_attempt_id,
            square_order_id

          FROM cart_reservations

          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND checkout_attempt_id = ?
            AND square_order_id = ?

          LIMIT 1
        `)
        .bind(
          checkoutReservation.reservation_id,
          cartId,
          checkoutAttemptId,
          squareOrderId
        )
        .first();


    if (!paidReservation) {
      throw new Error(
        'Paid checkout reservation could not be found.'
      );
    }


    /*
     * Idempotency:
     *
     * If this exact reservation was already
     * converted, do not increment quantity_sold
     * again.
     */
    if (paidReservation.status !== 'converted') {

      if (paidReservation.status !== 'active') {
        throw new Error(
          `Paid reservation has unexpected status: ${paidReservation.status}`
        );
      }


      /*
       * Load the authoritative quantities that
       * were held by this reservation.
       */
      const paidItemsResult =
        await env.OBA_DB
          .prepare(`
            SELECT
              ri.inventory_item_id,
              ri.quantity

            FROM cart_reservation_items AS ri

            WHERE
              ri.reservation_id = ?

            ORDER BY
              ri.inventory_item_id
          `)
          .bind(
            paidReservation.reservation_id
          )
          .all();

      const paidItems =
        paidItemsResult.results ?? [];

      if (paidItems.length === 0) {
        throw new Error(
          'Paid reservation contains no inventory items.'
        );
      }


            /*
       * Build one atomic D1 batch:
       *
       * 1. Increment quantity_sold for every
       *    reserved inventory item.
       *
       * 2. Convert the reservation from active
       *    to converted.
       *
       * If any statement fails, the batch rolls
       * back rather than leaving a partial sale.
       */
      const conversionStatements = [];

      for (const paidItem of paidItems) {

        const quantity =
          Number(paidItem.quantity);

        const inventoryItemId =
          Number(
            paidItem.inventory_item_id
          );

        if (
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          !Number.isInteger(inventoryItemId)
        ) {
          throw new Error(
            'Paid reservation contains invalid inventory data.'
          );
        }

        // 00C: consume only stock assigned to Online Orders.


        conversionStatements.push(env.OBA_DB.prepare(`


          UPDATE inventory_allocations SET quantity_allocated = quantity_allocated - ?, updated_at=CURRENT_TIMESTAMP


          WHERE inventory_item_id=? AND status='active'


            AND location_id=(SELECT location_id FROM inventory_locations WHERE location_type='online' AND status='active' ORDER BY location_id LIMIT 1)


            AND quantity_allocated >= ?


            AND EXISTS (SELECT 1 FROM cart_reservations WHERE reservation_id=? AND status='active' AND square_order_id=?)


        `).bind(quantity,inventoryItemId,quantity,paidReservation.reservation_id,squareOrderId));


        conversionStatements.push(env.OBA_DB.prepare(`


          INSERT INTO inventory_movements(inventory_item_id,movement_type,from_location_id,quantity,reason,reference_type,reference_id,created_by)


          VALUES (CASE WHEN changes()=1 THEN ? ELSE NULL END, 'sale', (SELECT location_id FROM inventory_locations WHERE location_type='online' AND status='active' ORDER BY location_id LIMIT 1), ?, 'Square completed payment', 'square_order', ?, 'checkout')


        `).bind(inventoryItemId,quantity,squareOrderId));


        conversionStatements.push(
          env.OBA_DB
            .prepare(`
              UPDATE inventory_items

              SET
                quantity_sold =
                  quantity_sold + ?,

                updated_at =
                  CURRENT_TIMESTAMP

              WHERE
                inventory_item_id = ?
                AND drop_id = ?
            `)
            .bind(
              quantity,
              inventoryItemId,
              paidReservation.drop_id
            )
        );
      }


      /*
       * The final statement changes the
       * reservation state.
       *
       * status = 'active' is the one-way
       * conversion guard.
       */
      conversionStatements.push(
        env.OBA_DB
          .prepare(`
            UPDATE cart_reservations

            SET
              status = 'converted',
              updated_at = CURRENT_TIMESTAMP

            WHERE
              reservation_id = ?
              AND cart_id = ?
              AND checkout_attempt_id = ?
              AND square_order_id = ?
              AND status = 'active'
          `)
          .bind(
            paidReservation.reservation_id,
            cartId,
            checkoutAttemptId,
            squareOrderId
          )
      );


            await env.OBA_DB.batch(
        conversionStatements
      );
    }


    /*
     * Verify the authoritative end state.
     *
     * This also makes a repeated execution safe:
     * a previously converted reservation reaches
     * this same verified state without adding sold
     * inventory again.
     */
    const convertedReservation =
      await env.OBA_DB
        .prepare(`
          SELECT
            reservation_id,
            status,
            checkout_attempt_id,
            square_order_id

          FROM cart_reservations

          WHERE
            reservation_id = ?
            AND cart_id = ?
            AND checkout_attempt_id = ?
            AND square_order_id = ?

          LIMIT 1
        `)
        .bind(
          checkoutReservation.reservation_id,
          cartId,
          checkoutAttemptId,
          squareOrderId
        )
        .first();


    if (
      !convertedReservation ||
      convertedReservation.status !== 'converted'
    ) {
      throw new Error(
        'Paid reservation conversion could not be verified.'
      );
    }


    checkoutReservation =
      convertedReservation;

    await env.OBA_DB.prepare(`
      UPDATE checkout_attempts
      SET checkout_status = 'completed', updated_at = CURRENT_TIMESTAMP
      WHERE checkout_attempt_id = ? AND square_order_id = ?
        AND payment_status = 'COMPLETED'
        AND EXISTS (
          SELECT 1 FROM cart_reservations
          WHERE reservation_id = ? AND status = 'converted'
        )
    `).bind(checkoutAttemptId, squareOrderId, convertedReservation.reservation_id).run();

  } catch (databaseError) {

    /*
     * IMPORTANT:
     *
     * Square has already confirmed payment.
     * We therefore must NOT tell the customer
     * that their payment failed or encourage
     * another payment.
     *
     * Record this as a critical reconciliation
     * problem instead.
     */
    console.error(
      'CRITICAL: Square payment completed but inventory reservation could not be converted.',
      {
        cartId,

        reservationId:
          checkoutReservation.reservation_id,

        checkoutAttemptId,

        squareOrderId,

        squarePaymentId,

        error:
          databaseError instanceof Error
            ? databaseError.message
            : String(databaseError)
      }
    );
    try {
      await env.OBA_DB.prepare(`
        UPDATE checkout_attempts
        SET checkout_status = 'inventory_reconciliation_failed', updated_at = CURRENT_TIMESTAMP
        WHERE checkout_attempt_id = ? AND square_order_id = ?
          AND payment_status = 'COMPLETED'
          AND checkout_status != 'completed'
      `).bind(checkoutAttemptId, squareOrderId).run();
    } catch (trackingError) {
      console.error('CRITICAL: Unable to flag paid checkout inventory exception.', {
        checkoutAttemptId, squareOrderId,
        error: trackingError instanceof Error ? trackingError.message : String(trackingError)
      });
    }
  }
}

        /* =========================================
           ATTACH SQUARE PAYMENT TO RECOVERY RECORD
        ========================================== */

        if (
          validatedFulfillment.type === 'delivery' &&
          deliveryCheckoutId
        ) {
          try {
            const recoveryPaymentUpdate =
              await env.OBA_DB
                .prepare(`
                  UPDATE delivery_checkout_recovery

                  SET
                    square_payment_id = ?,
                    payment_status = ?,
                    recovery_status = ?,
                    updated_at = CURRENT_TIMESTAMP

                  WHERE
                    checkout_id = ?
                    AND square_order_id = ?
                    AND square_payment_id IS NULL
                    AND payment_status = ?
                    AND recovery_status = ?
                `)
                .bind(
                  squarePaymentId,
                  squarePaymentStatus,
                  squarePaymentStatus === 'COMPLETED'
                    ? 'payment_completed'
                    : 'payment_updated',
                  deliveryCheckoutId,
                  squareOrderId,
                  'pending',
                  'order_created'
                )
                .run();

            if (
              recoveryPaymentUpdate.meta?.changes !== 1
            ) {
              throw new Error(
                'Delivery recovery payment link was not updated.'
              );
            }

          } catch (databaseError) {
            console.error(
              'CRITICAL: Square payment succeeded but recovery record could not be updated with payment data.',
              {
                checkoutId:
                  deliveryCheckoutId,

                squareOrderId,

                squarePaymentId,

                paymentStatus:
                  squarePaymentStatus,

                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );
          }
        }


        /* =========================================
           SAVE DELIVERY ORDER TO OBA DATABASE
        ========================================== */

        if (validatedFulfillment.type === 'delivery') {
          try {
            await env.OBA_DB
              .prepare(`
                INSERT OR IGNORE INTO delivery_orders (
                  square_order_id,
                  square_payment_id,
                  recipient_first_name,
                  recipient_last_name,
                  email,
                  phone,
                  address,
                  city,
                  zip,
                  delivery_date,
                  delivery_window,
                  delivery_notes,
                  order_notes,
                  delivery_fee_cents,
                  distance_meters,
                  distance_miles,
                  route_duration,
                  status
                )
                VALUES (
                  ?, ?, ?, ?, ?, ?, ?, ?, ?,
                  ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
              `)
              .bind(
                squareOrderId,
                squarePaymentId,
                validatedCustomer.firstName,
                validatedCustomer.lastName,
                validatedCustomer.email,
                validatedCustomer.phone,
                validatedFulfillment.address,
                validatedFulfillment.city,
                validatedFulfillment.zip,
                validatedFulfillment.date,
                validatedFulfillment.window,
                validatedFulfillment.notes,
                orderNotes,
                deliveryFeeCents,
                deliveryDistanceMeters,
                Number(
                  deliveryDistanceMiles.toFixed(2)
                ),
                deliveryDuration,
                'pending'
              )
              .run();

          } catch (databaseError) {
            console.error(
              'CRITICAL: Square payment succeeded but delivery order could not be saved to D1.',
              {
                squareOrderId,
                squarePaymentId,
                error:
                  databaseError instanceof Error
                    ? databaseError.message
                    : String(databaseError)
              }
            );
          }
        }


        /* =========================================
           SUCCESS
        ========================================== */

        return Response.json(
          {
            ok: true,

            message:
              'Square Sandbox payment completed.',

            items: squareChargeItems,

            subtotalCents,

            orderId:
              squareOrderId,

            squareTotalCents,

            paymentProcessed: true,

            paymentId:
              squarePaymentId,

            paymentStatus:
              squarePaymentStatus,
            inventoryReconciled: checkoutReservation?.status === 'converted',
            inventoryReviewRequired: squarePaymentStatus === 'COMPLETED' && checkoutReservation?.status !== 'converted',

            receiptUrl:
              squarePaymentData.payment
                ?.receipt_url ??
              null
          },
          {
            headers: corsHeaders
          }
        );

      } catch (error) {
        console.error(
          'Square checkout error:',
          {
            checkoutAttemptId,
            squareCheckoutPhase,
            squareOrderId:
              activeSquareOrderId,
            error:
              error instanceof Error
                ? error.message
                : String(error)
          }
        );

        try {
          if (
            squareCheckoutPhase ===
              'creating_order_request'
          ) {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id IS NULL
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                'order_request_ambiguous',
                checkoutAttemptId,
                'creating_order',
                'pending',
                requestFingerprint
              )
              .run();

          } else if (
            squareCheckoutPhase ===
              'creating_payment_request' &&
            activeSquareOrderId
          ) {
            await env.OBA_DB
              .prepare(`
                UPDATE checkout_attempts
                SET
                  checkout_status = ?,
                  updated_at = CURRENT_TIMESTAMP
                WHERE
                  checkout_attempt_id = ?
                  AND checkout_status = ?
                  AND payment_status = ?
                  AND square_order_id = ?
                  AND square_payment_id IS NULL
                  AND request_fingerprint = ?
              `)
              .bind(
                'payment_request_ambiguous',
                checkoutAttemptId,
                'order_created',
                'pending',
                activeSquareOrderId,
                requestFingerprint
              )
              .run();
          }

        } catch (databaseError) {
          console.error(
            'Checkout attempt could not be marked ambiguous after Square exception.',
            {
              checkoutAttemptId,
              squareCheckoutPhase,
              squareOrderId:
                activeSquareOrderId,
              error:
                databaseError instanceof Error
                  ? databaseError.message
                  : String(databaseError)
            }
          );
        }

        const paymentMayBePending =
          squareCheckoutPhase ===
            'creating_payment_request' ||
          squareCheckoutPhase ===
            'payment_received';

        return Response.json(
          {
            ok: false,
            error:
              paymentMayBePending
                ? 'Your payment may still be processing. Please do not submit another payment yet.'
                : 'We could not confirm the Square order result. Please do not submit this checkout again yet.',
            paymentPending:
              paymentMayBePending,
            orderId:
              activeSquareOrderId
          },
          {
            status: 409,
            headers: corsHeaders
          }
        );
      }
    }


    /* =========================================
       NOT FOUND
    ========================================== */

    return Response.json(
      {
        ok: false,
        error: 'Not Found'
      },
      {
        status: 404
      }
    );
  }
};
