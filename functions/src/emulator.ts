// Whether this is the Functions emulator (`yarn sandbox`, sandbox/README.md), which sets the variable itself; a deployed function never has it.
// Whatever would reach an outside service checks it, so that trying the site locally sends no mail, uploads nothing and pings nobody.
export const IN_EMULATOR = process.env.FUNCTIONS_EMULATOR === 'true';
