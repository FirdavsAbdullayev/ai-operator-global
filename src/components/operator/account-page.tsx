import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { usePreferences } from "./preferences";
import { PublicFooter, PublicHeader } from "./public";

export function AccountPage({
  page,
}: {
  page: "login" | "register" | "forgot-password" | "reset-password";
}) {
  const { t } = usePreferences();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationType, setOrganizationType] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const registering = page === "register";
  const title = registering
    ? t(
        "Biznesingiz uchun yangi boshlanish",
        "A fresh start for your business",
        "Новое начало для вашего бизнеса",
      )
    : page === "login"
      ? t("Xush kelibsiz", "Welcome back", "С возвращением")
      : t("Parolni tiklash", "Reset your password", "Восстановить пароль");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      if (page === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/dashboard`,
            data: {
              full_name: fullName.trim(),
              phone: phone.trim(),
              organization_name: organizationName.trim(),
              organization_type: organizationType,
            },
          },
        });
        if (error) throw error;
        if (data.session) {
          await navigate({ to: "/dashboard" });
          return;
        }
        setFeedback({
          type: "ok",
          text: t(
            "Ro‘yxatdan o‘tdingiz! Elektron pochtangizga yuborilgan havola orqali hisobingizni tasdiqlang.",
            "Account created! Please check your email to confirm your address before signing in.",
            "Аккаунт создан! Подтвердите адрес электронной почты по ссылке из письма.",
          ),
        });
      } else if (page === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        await navigate({ to: "/dashboard" });
      } else if (page === "forgot-password") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setFeedback({
          type: "ok",
          text: t(
            "Parolni tiklash havolasi elektron pochtangizga yuborildi.",
            "Password reset link sent to your email.",
            "Ссылка для сброса пароля отправлена на вашу почту.",
          ),
        });
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setFeedback({
          type: "ok",
          text: t(
            "Parolingiz yangilandi. Boshqaruv paneliga yo‘naltirilmoqdasiz…",
            "Password updated. Redirecting to workspace…",
            "Пароль обновлён. Переход в кабинет…",
          ),
        });
        await navigate({ to: "/dashboard" });
      }
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : t("So‘rov bajarilmadi", "Request failed", "Ошибка запроса"),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PublicHeader />
      <main className="section">
        <div className="container-wide mx-auto max-w-lg">
          <p className="section-kicker">AI Operator</p>
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="mb-7 mt-3 text-xs leading-6 text-muted-foreground">
            {registering
              ? t(
                  "Hisob yarating va tashkilotingiz uchun aqlli operatorni ishga tushiring.",
                  "Create your account and set up an intelligent operator for your organization.",
                  "Создайте аккаунт и настройте умного оператора для организации.",
                )
              : page === "login"
                ? t(
                    "Boshqaruv paneliga kirish uchun elektron pochta va parolingizni kiriting.",
                    "Enter your email and password to access your workspace.",
                    "Введите почту и пароль для входа в кабинет.",
                  )
                : t(
                    "Hisobingizga kirishni tiklash uchun quyidagi maydonni to‘ldiring.",
                    "Complete the form below to recover access to your account.",
                    "Заполните форму ниже для восстановления доступа.",
                  )}
          </p>

          {feedback && (
            <div
              className={`mb-6 rounded-md border p-4 text-xs leading-6 ${
                feedback.type === "ok"
                  ? "border-green-dark bg-accent text-foreground"
                  : "border-foreground bg-secondary text-foreground"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-5">
            {registering && (
              <>
                <label className="form-field">
                  {t("To‘liq ism", "Full name", "Полное имя")}
                  <input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
                </label>
                <label className="form-field">
                  {t("Telefon raqami", "Phone number", "Номер телефона")}
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 90 123 45 67"
                  />
                </label>
              </>
            )}
            {page !== "reset-password" && (
              <label className="form-field">
                {t("Elektron pochta", "Email", "Электронная почта")}
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {page !== "forgot-password" && (
              <label className="form-field">
                {page === "reset-password"
                  ? t("Yangi parol", "New password", "Новый пароль")
                  : t("Parol", "Password", "Пароль")}
                <input
                  required
                  minLength={6}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            {registering && (
              <>
                <label className="form-field">
                  {t("Tashkilot nomi", "Organization name", "Название организации")}
                  <input
                    required
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  {t("Tashkilot turi", "Organization type", "Тип организации")}
                  <select
                    required
                    value={organizationType}
                    onChange={(e) => setOrganizationType(e.target.value)}
                  >
                    <option value="">{t("Tanlang", "Select", "Выберите")}</option>
                    <option value="education">
                      {t("Ta’lim markazi", "Education center", "Учебный центр")}
                    </option>
                    <option value="medical">
                      {t("Tibbiyot markazi", "Medical center", "Медицинский центр")}
                    </option>
                    <option value="company">{t("Kompaniya", "Company", "Компания")}</option>
                    <option value="other">{t("Boshqa", "Other", "Другое")}</option>
                  </select>
                </label>
              </>
            )}
            {page === "login" && (
              <Link className="text-right text-xs font-semibold" to="/forgot-password">
                {t("Parolni unutdingizmi?", "Forgot password?", "Забыли пароль?")}
              </Link>
            )}
            <Button type="submit" disabled={submitting} className="mt-1">
              {submitting && <Loader2 className="animate-spin" />}
              {registering
                ? t("Ro‘yxatdan o‘tish", "Create account", "Зарегистрироваться")
                : page === "login"
                  ? t("Kirish", "Log in", "Войти")
                  : t("Parolni tiklash", "Reset password", "Восстановить пароль")}
              {!submitting && <ArrowRight />}
            </Button>
          </form>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            {registering
              ? t("Hisobingiz bormi?", "Already have an account?", "Уже есть аккаунт?")
              : t("Hisobingiz yo‘qmi?", "Don’t have an account?", "Нет аккаунта?")}{" "}
            <Link className="font-bold text-foreground" to={registering ? "/login" : "/register"}>
              {registering
                ? t("Kirish", "Log in", "Войти")
                : t("Ro‘yxatdan o‘tish", "Sign up", "Регистрация")}
            </Link>
          </p>
        </div>
      </main>
      <PublicFooter />
    </>
  );
}
