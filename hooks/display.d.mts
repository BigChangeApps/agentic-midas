// Types for the vendored run display module (display.mjs), which register.tsx registers.
import type { EngineInterface, On } from 'claude-code'

export declare function register(on: On): void
export declare function startDisplay($: EngineInterface): Promise<void>
