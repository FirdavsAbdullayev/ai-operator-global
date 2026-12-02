import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Moon, Sun, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";

export type Language = "uz" | "uz_cyrl" | "en" | "ru";
type Text = (uz: string, en: string, ru: string) => string;

const CYR_MULTI: Array<[RegExp, string]> = [
  [/O‘|O'|O`/g, "Ў"],
  [/o‘|o'|o`/g, "ў"],
  [/G‘|G'|G`/g, "Ғ"],
  [/g‘|g'|g`/g, "ғ"],
  [/Sh|SH/g, "Ш"],
  [/sh/g, "ш"],
  [/Ch|CH/g, "Ч"],
  [/ch/g, "ч"],
  [/Ya|YA/g, "Я"],
  [/ya/g, "я"],
  [/Yo|YO/g, "Ё"],
  [/yo/g, "ё"],
  [/Yu|YU/g, "Ю"],
  [/yu/g, "ю"],
  [/Ye|YE/g, "Е"],
  [/ye/g, "е"],
];

const CYR_SINGLE: Record<string, string> = {
  A: "А",
  a: "а",
  B: "Б",
  b: "б",
  D: "Д",
  d: "д",
  E: "Э",
  e: "е",
  F: "Ф",
  f: "ф",
  G: "Г",
  g: "г",
  H: "Ҳ",
  h: "ҳ",
  I: "И",
  i: "и",
  J: "Ж",
  j: "ж",
  K: "К",
  k: "к",
  L: "Л",
  l: "л",
  M: "М",
  m: "м",
  N: "Н",
  n: "н",
  O: "О",
  o: "о",
  P: "П",
  p: "п",
  Q: "Қ",
  q: "қ",
  R: "Р",
  r: "р",
  S: "С",
  s: "с",
  T: "Т",
  t: "т",
  U: "У",
  u: "у",
  V: "В",
  v: "в",
  X: "Х",
  x: "х",
  Y: "Й",
  y: "й",
  Z: "З",
  z: "з",
  "’": "ъ",
  "'": "ъ",
};

export function latinToUzbekCyrillic(input: string): string {
  let out = input;
  for (const [pattern, replacement] of CYR_MULTI) {
    out = out.replace(pattern, replacement);
  }
  let res = "";
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]!;
    res += CYR_SINGLE[ch] ?? ch;
  }
  return res;
}

const Context = createContext<{
  language: Language;
  apiLanguage: "uz" | "en" | "ru";
  setLanguage: (l: Language) => void;
  dark: boolean;
  toggleTheme: () => void;
  t: Text;
}>({
  language: "uz",
  apiLanguage: "uz",
  setLanguage: () => {},
  dark: false,
  toggleTheme: () => {},
  t: (uz) => uz,
});

export function Preferences({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("uz");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(window.matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    document.documentElement.lang = language === "uz_cyrl" ? "uz" : language;
  }, [language]);

  const apiLanguage: "uz" | "en" | "ru" =
    language === "en" ? "en" : language === "ru" ? "ru" : "uz";

  return (
    <Context.Provider
      value={{
        language,
        apiLanguage,
        setLanguage,
        dark,
        toggleTheme: () => setDark((v) => !v),
        t: (uz, en, ru) => {
          if (language === "en") return en;
          if (language === "ru") return ru;
          if (language === "uz_cyrl") return latinToUzbekCyrillic(uz);
          return uz;
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}

export const usePreferences = () => useContext(Context);

export function PreferenceControls() {
  const { language, setLanguage, dark, toggleTheme, t } = usePreferences();
  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-1.5 text-xs font-semibold">
        <Globe size={15} />
        <select
          aria-label={t("Til", "Language", "Язык")}
          value={language}
          onChange={(e) => {
            const l = e.target.value;
            if (l === "uz" || l === "uz_cyrl" || l === "en" || l === "ru") setLanguage(l);
          }}
          className="bg-transparent outline-none"
        >
          <option value="uz">UZ (Lotin)</option>
          <option value="uz_cyrl">ЎЗ (Кирилл)</option>
          <option value="en">EN</option>
          <option value="ru">RU</option>
        </select>
      </label>
      <Button
        variant="ghost"
        size="icon"
        onClick={toggleTheme}
        title={t("Mavzuni almashtirish", "Switch theme", "Сменить тему")}
        aria-label={t("Mavzuni almashtirish", "Switch theme", "Сменить тему")}
      >
        {dark ? <Sun /> : <Moon />}
      </Button>
    </div>
  );
}
