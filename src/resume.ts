import { RESUME_KEY } from './config';
import type { ResumeState } from './types';

export function loadResume(): ResumeState | null {
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as ResumeState;
    if (!data || typeof data.week !== 'string') return null;
    if (data.view === 'uncooked' || data.view === 'menu') return data;
    if (!data.week) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveResume(state: ResumeState): void {
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}
