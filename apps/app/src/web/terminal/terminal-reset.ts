// Clears the screen, scrollback and modes while keeping the emulator. ghostty-web's own reset() frees
// its WebAssembly terminal and makes another in the same memory, and the next resize then draws raw
// memory as text.
export const TERMINAL_RESET = '\u001bc';
