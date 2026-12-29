import { useAppStore } from "../store/useAppStore";

/** The text in the app's language, for places without a table of strings. */
export const say = (ru: string, en: string): string => (useAppStore.getState().settings.language === "en" ? en : ru);
