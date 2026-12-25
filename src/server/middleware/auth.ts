import type { NextFunction, Request, Response } from 'express';
import { DEFAULT_USER_PREFERENCES, type UserDto, type UserPreferences } from '../../shared/types.js';
import type { AppDatabase } from '../db.js';
import { sha256 } from '../utils/crypto.js';

export const SESSION_COOKIE_NAME = 'qingjian_session';

export interface AuthRequest extends Request {
  user?: UserDto;
  sessionId?: string;
}

interface SessionUserRow {
  session_id: string;
  expires_at: string;
  id: string;
  username: string;
  email: string;
  preferences_json: string;
  created_at: string;
}

export function parsePreferences(json: string | null | undefined): UserPreferences {
  if (!json) return { ...DEFAULT_USER_PREFERENCES };
  try {
    const parsed = JSON.parse(json) as Partial<UserPreferences>;
    const theme =
      parsed.theme === 'mist' ||
      parsed.theme === 'paper' ||
      parsed.theme === 'celadon' ||
      parsed.theme === 'ink'
        ? parsed.theme
        : DEFAULT_USER_PREFERENCES.theme;
    const fontFamily = parsed.fontFamily === 'serif' ? 'serif' : 'sans';
    const fontSize =
      typeof parsed.fontSize === 'number' && parsed.fontSize >= 13 && parsed.fontSize <= 22
        ? parsed.fontSize
        : DEFAULT_USER_PREFERENCES.fontSize;
    const lineHeight =
      typeof parsed.lineHeight === 'number' && parsed.lineHeight >= 1.4 && parsed.lineHeight <= 2.4
        ? parsed.lineHeight
        : DEFAULT_USER_PREFERENCES.lineHeight;
    return { theme, fontFamily, fontSize, lineHeight };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function attachOptionalUser(db: AppDatabase) {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof rawToken !== 'string' || !rawToken.trim()) {
      return next();
    }

    const tokenHash = sha256(rawToken);
    const row = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at,
                u.id, u.username, u.email, u.preferences_json, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as SessionUserRow | undefined;

    if (!row) {
      return next();
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
      return next();
    }

    req.sessionId = row.session_id;
    req.user = {
      id: row.id,
      username: row.username,
      email: row.email,
      preferences: parsePreferences(row.preferences_json),
      createdAt: row.created_at,
    };
    return next();
  };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: '请先登录您的清笺账号' });
    return;
  }
  next();
}
