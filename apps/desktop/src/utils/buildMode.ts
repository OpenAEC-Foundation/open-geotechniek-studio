/** The managed bundle never falls back to browser storage, popups or public APIs. */
export const IS_PLATFORM = import.meta.env.MODE === "platform";
