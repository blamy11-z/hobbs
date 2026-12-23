export type Verdict = 'caught' | 'missed' | 'timeout' | 'invalid';
export interface Break { id: string; file: string; line: number; column: number; start: number; end: number; fn: string; op: string; before: string; after: string }
export interface Target { file: string; testDir: string }           // paths relative to the repo root, forward slashes
// A spare model for the hours when the main one is at its limit. keyVariable is the variable's name, never the key.
export interface Relief { provider: string; model: string; keyVariable?: string }
export interface Config { relief?: Relief[]; repo: string; sonarProject: string; baseBranch: string; targets: Target[]; hours: number; writerModels: string[]; inspectorModel: string; testTimeoutMs: number; gateTimeoutMs: number; maxAttempts: number; casesPerFunction: number }
export interface Case { id: string; file: string; fn: string; testDir: string; breaks: Break[] }
export type Event = { t: string; kind: EventKind } & Record<string, unknown>;
export type EventKind = 'shift.started' | 'shift.resumed' | 'shift.ended' | 'break.tested' | 'case.opened' | 'case.judged' | 'case.written' | 'case.proved' | 'case.pr' | 'case.gate' | 'case.merged' | 'case.dropped' | 'wait' | 'model.changed';
