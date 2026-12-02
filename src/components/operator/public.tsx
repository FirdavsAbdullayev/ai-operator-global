import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  MessageSquare,
  ShieldCheck,
  Send,
  AudioLines,
  Globe,
  BookOpen,
  Menu,
  X,
  Phone,
  Building2,
  GraduationCap,
  Stethoscope,
  ShoppingBag,
  ArrowUpRight,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PreferenceControls, usePreferences } from "./preferences";
import { useAuth } from "@/lib/auth-context";
import { activationPhone, initialPlans } from "@/lib/operator-plans";
import { FloatingWebsiteChatbot, HeroWebsiteChatbot } from "./website-chatbot";
export function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark">
        <AudioLines size={23} />
      </span>
      <span>
        AI Operator<span className="text-green">.</span>
      </span>
    </Link>
  );
}
export function PublicHeader() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <>
      <header className="site-header">
        <div className="container-wide flex items-center justify-between gap-4">
          <Brand />
          <nav className="desktop-nav flex items-center gap-7">
            <Link to="/features" className="nav-link">
              {t("Imkoniyatlar", "Features", "Возможности")}
            </Link>
            <Link to="/pricing" className="nav-link">
              {t("Tariflar", "Pricing", "Тарифы")}
            </Link>
            <Link to="/about" className="nav-link">
              {t("Biz haqimizda", "About us", "О нас")}
            </Link>
            <Link to="/contact" className="nav-link">
              {t("Bog‘lanish", "Contact", "Контакты")}
            </Link>
          </nav>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <PreferenceControls />
            {user ? (
              <Button asChild className="hidden whitespace-nowrap sm:inline-flex">
                <Link to="/dashboard">
                  {t("Boshqaruv paneli", "Workspace", "Кабинет")}
                  <ArrowUpRight />
                </Link>
              </Button>
            ) : (
              <>
                <Link to="/login" className="nav-link hidden whitespace-nowrap sm:block">
                  {t("Kirish", "Log in", "Войти")}
                </Link>
                <Button asChild className="hidden whitespace-nowrap sm:inline-flex">
                  <Link to="/register">
                    {t("Boshlash", "Get started", "Начать")}
                    <ArrowUpRight />
                  </Link>
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label={t("Menyu", "Menu", "Меню")}
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </Button>
          </div>
        </div>
      </header>
      {open && (
        <nav className="border-b bg-background anim-fade-up">
          <div className="container-wide grid gap-3.5 py-5 text-sm font-medium">
            <Link to="/features" onClick={() => setOpen(false)}>
              {t("Imkoniyatlar", "Features", "Возможности")}
            </Link>
            <Link to="/pricing" onClick={() => setOpen(false)}>
              {t("Tariflar", "Pricing", "Тарифы")}
            </Link>
            <Link to="/about" onClick={() => setOpen(false)}>
              {t("Biz haqimizda", "About us", "О нас")}
            </Link>
            <Link to="/contact" onClick={() => setOpen(false)}>
              {t("Bog‘lanish", "Contact", "Контакты")}
            </Link>
            <div className="border-t pt-3 flex flex-wrap gap-3">
              {user ? (
                <Link
                  to="/dashboard"
                  className="font-bold text-green-dark"
                  onClick={() => setOpen(false)}
                >
                  {t("Boshqaruv paneli", "Workspace", "Кабинет")}
                </Link>
              ) : (
                <>
                  <Link to="/login" onClick={() => setOpen(false)}>
                    {t("Kirish", "Log in", "Войти")}
                  </Link>
                  <Link
                    to="/register"
                    className="font-bold text-green-dark"
                    onClick={() => setOpen(false)}
                  >
                    {t("Boshlash", "Get started", "Начать")}
                  </Link>
                </>
              )}
            </div>
          </div>
        </nav>
      )}
    </>
  );
}
export function PublicFooter() {
  const { t } = usePreferences();
  return (
    <footer className="footer">
      <div className="container-wide">
        <div className="flex flex-wrap items-start justify-between gap-8">
          <div>
            <Brand />
            <p className="mt-4 max-w-xs text-xs leading-6 text-muted-foreground">
              {t(
                "Mijozlaringizga yaqinroq. Biznesingizga ko‘proq vaqt.",
                "Closer to your customers. More time for your business.",
                "Ближе к клиентам. Больше времени для бизнеса.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-3 text-xs font-medium">
            <Link to="/features" className="whitespace-nowrap hover:text-green-dark">
              {t("Imkoniyatlar", "Features", "Возможности")}
            </Link>
            <Link to="/pricing" className="whitespace-nowrap hover:text-green-dark">
              {t("Tariflar", "Pricing", "Тарифы")}
            </Link>
            <Link to="/contact" className="whitespace-nowrap hover:text-green-dark">
              {t("Bog‘lanish", "Contact", "Контакты")}
            </Link>
            <Link to="/dashboard" className="whitespace-nowrap hover:text-green-dark">
              {t("Boshqaruv paneli", "Workspace", "Кабинет")}
            </Link>
          </div>
        </div>
        <div className="mt-9 flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-[10px] text-muted-foreground">
          <span>© 2026 AI Operator</span>
          <span>
            {t("O‘zbekistonda yaratilgan", "Made in Uzbekistan", "Создано в Узбекистане")}
          </span>
        </div>
      </div>
      <FloatingWebsiteChatbot />
    </footer>
  );
}
function ProductVisual() {
  const { t } = usePreferences();
  return (
    <div className="hero-grid anim-fade-up anim-delay-3">
      <div className="hero-note">
        <span className="mb-4 inline-flex text-green">
          <MessageSquare size={24} />
        </span>
        <strong>
          {t("Har bir mijozga e’tibor", "Every customer matters", "Внимание каждому клиенту")}
        </strong>
        {t(
          "Matn, ovozli xabar yoki Telegram jonli qo‘ng‘iroq — savollar javobsiz qolmasin.",
          "Text, voice notes, or live Telegram calls — no question left unanswered.",
          "Текст, голосовые или звонки в Telegram — ни один вопрос без ответа.",
        )}
        <div className="mt-6 flex items-center gap-2">
          <span className="status-dot" />
          {t("24/7 muloqot uchun", "Built for 24/7 conversations", "Для общения 24/7")}
        </div>
      </div>
      <HeroWebsiteChatbot />
      <div className="hero-note pl-5">
        <span className="mb-4 inline-flex text-green">
          <BookOpen size={24} />
        </span>
        <strong>
          {t(
            "Shevalarni ham tushunadi",
            "Understands regional dialects",
            "Понимает диалекты и речь",
          )}
        </strong>
        {t(
          "Toshkent, Vodiy, Samarqand-Buxoro, Xorazm va janubiy shevalarda yozilgan matn hamda ovozlarga tabiiy javob beradi.",
          "Responds naturally to regional Uzbek dialects as well as Russian and English speech.",
          "Естественно понимает узбекские диалекты, русскую и английскую речь.",
        )}
        <div className="mt-6 flex items-center gap-2 text-[11px] font-semibold text-paper">
          <Globe size={13} className="text-green" />
          <span>O‘zbek · Русский · English</span>
        </div>
      </div>
    </div>
  );
}
export function Features() {
  const { t } = usePreferences();
  const items = [
    {
      icon: Bot,
      title: t("Biznesingizga mos AI", "AI that fits your business", "ИИ для вашего бизнеса"),
      text: t(
        "Operator nomi, muloqot uslubi va javob berish qoidalarini o‘zingiz belgilang.",
        "Set your operator’s name, communication style, and response rules.",
        "Задайте имя оператора, стиль общения и правила ответов.",
      ),
    },
    {
      icon: BookOpen,
      title: t("O‘z bilimlar bazangiz", "Your own knowledge base", "Своя база знаний"),
      text: t(
        "Ma’lumotlar, hujjatlar va tez-tez so‘raladigan savollarni bir joyda boshqaring.",
        "Manage information, documents, and frequently asked questions in one place.",
        "Управляйте информацией, документами и частыми вопросами.",
      ),
    },
    {
      icon: Send,
      title: t("Telegram orqali muloqot", "Conversations on Telegram", "Общение в Telegram"),
      text: t(
        "Tashkilotingiz uchun alohida bot. Mijozlaringiz uchun tanish va qulay kanal.",
        "A separate bot for your organization. A familiar channel for your customers.",
        "Отдельный бот для организации. Привычный канал для клиентов.",
      ),
    },
    {
      icon: AudioLines,
      title: t("Ovozli xabarlar", "Voice messages", "Голосовые сообщения"),
      text: t(
        "Ovozli savollarni tushunish va ovozli javoblar. Alohida xizmat ulanishi talab etiladi.",
        "Understand voice questions and reply with audio. Requires a connected speech service.",
        "Понимание голосовых вопросов и ответы голосом. Требуется подключение сервиса.",
      ),
    },
    {
      icon: Globe,
      title: t(
        "Uch tilda, tabiiy muloqot",
        "Three languages, natural dialogue",
        "Три языка, естественное общение",
      ),
      text: t(
        "O‘zbek, rus va ingliz tillari. Oddiy nutq va hududiy shevalar uchun mo‘ljallangan.",
        "Uzbek, Russian, and English. Designed for everyday speech and regional dialects.",
        "Узбекский, русский и английский. Для повседневной речи и диалектов.",
      ),
    },
    {
      icon: ShieldCheck,
      title: t(
        "Ma’lumotlaringiz — faqat sizniki",
        "Your data stays yours",
        "Ваши данные — только ваши",
      ),
      text: t(
        "Har bir tashkilotning bilimlari, mijozlari va suhbatlari alohida saqlanadi.",
        "Each organization’s knowledge, customers, and conversations remain separate.",
        "Знания, клиенты и диалоги каждой организации хранятся отдельно.",
      ),
    },
  ];
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <article key={item.title} className="feature-item">
          <span className="icon-tile">
            <item.icon size={21} />
          </span>
          <h3 className="mb-3 mt-6 text-base font-bold">{item.title}</h3>
          <p className="text-xs leading-6 text-muted-foreground">{item.text}</p>
        </article>
      ))}
    </div>
  );
}
export function Plans() {
  const { t } = usePreferences();
  return (
    <div className="grid gap-5 md:grid-cols-3">
      {initialPlans.map((p) => (
        <article key={p.id} className={`pricing-card ${p.id === "pro" ? "featured" : ""}`}>
          {p.id === "pro" && (
            <span className="absolute -top-3 right-5 rounded bg-green px-3 py-1 text-[10px] font-bold text-ink">
              {t("Tavsiya etiladi", "Recommended", "Рекомендуем")}
            </span>
          )}
          <h3 className="text-xl font-bold">{p.name}</h3>
          <p className="mt-2 text-xs text-muted-foreground">
            {p.id === "free"
              ? t("Boshlash uchun", "To get started", "Для начала")
              : p.id === "pro"
                ? t(
                    "Rivojlanayotgan biznes uchun",
                    "For growing businesses",
                    "Для растущего бизнеса",
                  )
                : t("Katta jamoalar uchun", "For larger teams", "Для больших команд")}
          </p>
          <div className="price">{new Intl.NumberFormat("en-US").format(p.price)}</div>
          <div className="mb-7 text-xs text-muted-foreground">
            {t("so‘m / oy", "UZS / month", "сум / месяц")}
          </div>
          <Button asChild variant={p.id === "pro" ? "default" : "outline"} className="w-full">
            <Link to="/register">
              {t("Tarifni tanlash", "Choose plan", "Выбрать тариф")}
              <ArrowRight />
            </Link>
          </Button>
          <ul className="mt-7 space-y-4">
            {p.features.map((f) => (
              <li key={f[0]} className="flex items-start gap-2.5 text-xs">
                <Check size={15} className="shrink-0 text-green-dark" />
                {t(f[0], f[1], f[2])}
              </li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
export function Landing() {
  const { t } = usePreferences();
  return (
    <>
      <PublicHeader />
      <main>
        <section className="hero">
          <div className="container-wide text-center">
            <div className="eyebrow anim-fade-up">
              <span className="status-dot" />
              {t(
                "Biznesingiz uchun yangi avlod yordamchisi",
                "A new generation of business assistance",
                "Новое поколение помощников для бизнеса",
              )}
              <ChevronRight size={12} />
            </div>
            <h1 className="anim-fade-up anim-delay-1">
              AI Operator —<br />
              {t("Biznesingiz uchun 24/7", "Your business’s 24/7", "Для вашего бизнеса 24/7")}
              <br />
              <span className="text-green">
                {t("aqlli yordamchi", "intelligent assistant", "умный помощник")}
              </span>
            </h1>
            <p className="hero-copy anim-fade-up anim-delay-2">
              {t(
                "Inson operator o'rniga mijozlaringiz bilan suhbatlashadigan, savollariga javob beradigan va tashkilotingiz ishini avtomatlashtiradigan sun'iy intellekt.",
                "AI that talks with your customers, answers their questions, and automates your organization’s customer service.",
                "Искусственный интеллект, который общается с клиентами, отвечает на вопросы и автоматизирует работу вашей организации.",
              )}
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3 anim-fade-up anim-delay-2">
              <Button asChild size="lg" className="whitespace-nowrap">
                <Link to="/register">
                  {t("Boshlash", "Get started", "Начать")}
                  <ArrowUpRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="heroOutline" className="whitespace-nowrap">
                <Link to="/features">
                  {t("Imkoniyatlarni ko‘rish", "Explore features", "Смотреть возможности")}
                  <ArrowRight />
                </Link>
              </Button>
            </div>
            <p className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] text-hero-muted">
              <ShieldCheck size={13} />
              {t(
                "Bepul tarif mavjud · Har bir tashkilot uchun alohida bot",
                "Free plan available · A separate bot for each organization",
                "Бесплатный тариф · Отдельный бот для каждой организации",
              )}
            </p>
            <ProductVisual />
          </div>
        </section>
        <div className="border-b py-6">
          <div className="container-wide flex flex-wrap items-center justify-center gap-x-10 gap-y-4 text-xs text-muted-foreground">
            <span className="mr-3 text-[10px] font-semibold uppercase">
              {t("Har qanday biznes uchun", "For every business", "Для любого бизнеса")}
            </span>
            {[
              [GraduationCap, t("Ta’lim markazlari", "Education centers", "Учебные центры")],
              [Stethoscope, t("Tibbiyot markazlari", "Medical centers", "Медицинские центры")],
              [Building2, t("Tashkilotlar", "Organizations", "Организации")],
              [ShoppingBag, t("Onlayn do‘konlar", "Online stores", "Онлайн-магазины")],
            ].map(([Icon, label]) => {
              if (!Icon || typeof Icon === "string" || typeof label !== "string") return null;
              return (
                <span key={label} className="flex items-center gap-2">
                  <Icon size={17} />
                  {label}
                </span>
              );
            })}
          </div>
        </div>
        <section className="section">
          <div className="container-wide">
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="section-kicker">
                  {t("Qanday ishlaydi", "How it works", "Как это работает")}
                </p>
                <h2>
                  {t(
                    "Uch qadam. Bitta aqlli operator.",
                    "Three steps. One smart operator.",
                    "Три шага. Один умный оператор.",
                  )}
                </h2>
              </div>
              <p className="section-copy max-w-xs">
                {t(
                  "Murakkab sozlamalarsiz. Siz biznesingizga e’tibor qarating.",
                  "No complex setup. Focus on your business.",
                  "Без сложных настроек. Занимайтесь своим бизнесом.",
                )}
              </p>
            </div>
            <div className="grid gap-8 md:grid-cols-3">
              {[
                [
                  t(
                    "Tashkilotingizni ro‘yxatdan o‘tkazing",
                    "Register your organization",
                    "Зарегистрируйте организацию",
                  ),
                  t(
                    "Hisob yarating va administrator orqali faollashtiring.",
                    "Create an account and request administrator activation.",
                    "Создайте аккаунт и запросите активацию.",
                  ),
                ],
                [
                  t("Bilimlar bazasini to‘ldiring", "Add your knowledge", "Добавьте знания"),
                  t(
                    "Xizmatlar, narxlar va savol-javoblarni kiriting.",
                    "Add your services, prices, and frequently asked questions.",
                    "Добавьте услуги, цены и частые вопросы.",
                  ),
                ],
                [
                  t(
                    "Mijozlaringiz bilan bog‘laning",
                    "Connect with your customers",
                    "Общайтесь с клиентами",
                  ),
                  t(
                    "Alohida Telegram botingizni mijozlarga ulashing.",
                    "Share your dedicated Telegram bot with your customers.",
                    "Поделитесь отдельным Telegram-ботом с клиентами.",
                  ),
                ],
              ].map(([title, text], i) => (
                <article key={title} className="border-t pt-5">
                  <span className="text-xs font-semibold text-green-dark">0{i + 1}</span>
                  <h3 className="mb-3 mt-4 text-base font-bold">{title}</h3>
                  <p className="text-xs leading-6 text-muted-foreground">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="section border-y bg-secondary/40">
          <div className="container-wide">
            <p className="section-kicker">{t("Imkoniyatlar", "Capabilities", "Возможности")}</p>
            <div className="mb-10 flex flex-wrap items-center justify-between gap-5">
              <h2>
                {t(
                  "Oddiy bot emas. Sizning operatoringiz.",
                  "Not just a bot. Your operator.",
                  "Не просто бот. Ваш оператор.",
                )}
              </h2>
              <Link to="/features" className="flex items-center gap-2 text-xs font-semibold">
                {t("Barcha imkoniyatlar", "All features", "Все возможности")}
                <ArrowUpRight size={16} />
              </Link>
            </div>
            <Features />
          </div>
        </section>
        <section className="section">
          <div className="container-wide">
            <div className="mb-11 text-center">
              <p className="section-kicker">{t("Tariflar", "Pricing", "Тарифы")}</p>
              <h2>
                {t(
                  "Biznesingizga mos tarifni tanlang",
                  "Choose the right plan for your business",
                  "Выберите тариф для вашего бизнеса",
                )}
              </h2>
              <p className="mt-4 text-sm text-muted-foreground">
                {t(
                  "Kichik boshlang. Biznesingiz bilan birga rivojlaning.",
                  "Start small. Grow with your business.",
                  "Начните с малого. Растите вместе с бизнесом.",
                )}
              </p>
            </div>
            <Plans />
          </div>
        </section>
        <section className="section border-t">
          <div className="container-wide grid gap-8 md:grid-cols-[1fr_1.4fr]">
            <div>
              <p className="section-kicker">FAQ</p>
              <h2>{t("Savollaringiz bormi?", "Have questions?", "Есть вопросы?")}</h2>
              <p className="section-copy mt-4">
                {t(
                  "Kerakli javoblarni shu yerdan toping.",
                  "Find the answers you need here.",
                  "Найдите нужные ответы здесь.",
                )}
              </p>
            </div>
            <div>
              {[
                [
                  t("AI Operator nima?", "What is AI Operator?", "Что такое AI Operator?"),
                  t(
                    "Tashkilotingiz ma’lumotlariga asoslanib mijozlar bilan muloqot qilish uchun aqlli yordamchi.",
                    "An intelligent assistant designed to communicate with customers using your organization’s information.",
                    "Умный помощник для общения с клиентами на основе информации вашей организации.",
                  ),
                ],
                [
                  t(
                    "Telegram bot qanday ulanadi?",
                    "How is the Telegram bot connected?",
                    "Как подключается Telegram-бот?",
                  ),
                  t(
                    "Administrator BotFather orqali alohida bot yaratadi va hisobingiz faollashtirilgach uni xavfsiz ulaydi.",
                    "An administrator creates a dedicated bot through BotFather and connects it securely after account activation.",
                    "Администратор создаёт отдельного бота через BotFather и безопасно подключает его после активации.",
                  ),
                ],
                [
                  t(
                    "AI javobni bilmasa nima bo‘ladi?",
                    "What if the AI does not know an answer?",
                    "Что если ИИ не знает ответ?",
                  ),
                  t(
                    "Ma’lumot yetishmasligini bildiradi va inson operator bilan bog‘lanishni taklif qiladi. Narx yoki qoidalarni o‘ylab topmaydi.",
                    "It explains that information is unavailable and offers a human handoff. It must not invent prices or policies.",
                    "Сообщит об отсутствии информации и предложит связь с человеком. Не выдумает цены или правила.",
                  ),
                ],
                [
                  t(
                    "Hisobni qanday faollashtiraman?",
                    "How do I activate my account?",
                    "Как активировать аккаунт?",
                  ),
                  t(
                    "Ro‘yxatdan o‘tgach +998 90 261 06 05 raqami orqali administratorga murojaat qiling.",
                    "After registration, contact the administrator at +998 90 261 06 05.",
                    "После регистрации свяжитесь с администратором: +998 90 261 06 05.",
                  ),
                ],
              ].map(([q, a]) => (
                <details key={q} className="border-b py-5">
                  <summary className="cursor-pointer text-sm font-semibold">{q}</summary>
                  <p className="mt-4 text-xs leading-6 text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
        <section className="bg-hero py-14 text-hero-foreground">
          <div className="container-wide flex flex-wrap items-center justify-between gap-6">
            <div>
              <h2 className="text-3xl font-bold">
                {t(
                  "Biznesingizga ko‘proq vaqt ajrating.",
                  "Make more time for your business.",
                  "Больше времени для вашего бизнеса.",
                )}
              </h2>
              <p className="mt-3 text-sm text-hero-muted">
                {t(
                  "Mijozlar bilan muloqotni AI Operatorga topshiring.",
                  "Let AI Operator help with your customer conversations.",
                  "Доверьте общение с клиентами AI Operator.",
                )}
              </p>
            </div>
            <Button size="lg" asChild>
              <Link to="/register">
                {t("Hoziroq boshlash", "Get started now", "Начать сейчас")}
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <PublicFooter />
    </>
  );
}
export function PublicPage({ page }: { page: "features" | "pricing" | "about" | "contact" }) {
  const { t } = usePreferences();
  const title =
    page === "features"
      ? t(
          "Biznesingiz uchun barcha imkoniyatlar",
          "Everything your business needs",
          "Всё для вашего бизнеса",
        )
      : page === "pricing"
        ? t(
            "Oddiy va tushunarli tariflar",
            "Simple, transparent pricing",
            "Простые и понятные тарифы",
          )
        : page === "about"
          ? t(
              "AI Operator — biznesga aqlli yondashuv",
              "AI Operator — a smarter approach to business",
              "AI Operator — умный подход к бизнесу",
            )
          : t("Keling, bog‘lanamiz", "Let’s connect", "Давайте свяжемся");
  return (
    <>
      <PublicHeader />
      <main className="section">
        <div className="container-wide">
          <p className="section-kicker">AI Operator</p>
          <h1 className="mb-5 max-w-3xl text-4xl font-bold leading-tight">{title}</h1>
          <p className="section-copy mb-12">
            {page === "pricing"
              ? t(
                  "Barcha narxlar o‘zbek so‘mida. To‘lov xizmati hali ulanmagan; tarifni administrator orqali faollashtirish mumkin.",
                  "All prices are in Uzbek sum. Payments are not connected; plan activation is handled by the administrator.",
                  "Цены в узбекских сумах. Платежи не подключены; активация тарифа через администратора.",
                )
              : t(
                  "Mijozlaringizga yaqinroq bo‘lishingiz uchun yaratilgan.",
                  "Built to bring you closer to your customers.",
                  "Создано, чтобы быть ближе к вашим клиентам.",
                )}
          </p>
          {page === "features" ? (
            <Features />
          ) : page === "pricing" ? (
            <Plans />
          ) : page === "contact" ? (
            <div className="grid gap-8 md:grid-cols-2">
              <div className="feature-item">
                <span className="icon-tile">
                  <Phone size={20} />
                </span>
                <h2 className="mt-5 text-xl font-bold">
                  {t(
                    "Administrator bilan bog‘lanish",
                    "Contact the administrator",
                    "Связаться с администратором",
                  )}
                </h2>
                <p className="my-4 text-sm leading-7 text-muted-foreground">
                  {t(
                    "Platformadan to'liq foydalanish uchun administrator bilan bog'lanib, hisobingizni faollashtiring.",
                    "Contact the administrator to activate your account and start using the platform.",
                    "Свяжитесь с администратором для активации аккаунта и доступа к платформе.",
                  )}
                </p>
                <a className="text-2xl font-bold" href={`tel:${activationPhone}`}>
                  +998 90 261 06 05
                </a>
                <Button className="mt-7 flex" asChild>
                  <a href={`tel:${activationPhone}`}>
                    <Phone />
                    {t("Qo‘ng‘iroq qilish", "Call now", "Позвонить")}
                  </a>
                </Button>
              </div>
              <div className="py-7">
                <h2 className="text-xl font-bold">
                  {t("Sizga qanday yordam beramiz?", "How can we help?", "Чем мы можем помочь?")}
                </h2>
                <ul className="mt-6 space-y-5 text-sm text-muted-foreground">
                  {[
                    t("Hisobni faollashtirish", "Account activation", "Активация аккаунта"),
                    t(
                      "Telegram botni ulash",
                      "Telegram bot connection",
                      "Подключение Telegram-бота",
                    ),
                    t("Tarif tanlash va obuna", "Plans and subscriptions", "Тарифы и подписки"),
                    t("Texnik yordam", "Technical support", "Техническая поддержка"),
                  ].map((v) => (
                    <li className="flex items-center gap-3" key={v}>
                      <Check size={17} className="text-green-dark" />
                      {v}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-8 md:grid-cols-2">
                <div>
                  <h2 className="mb-5 text-2xl font-bold">
                    {t("Bizning maqsadimiz", "Our mission", "Наша цель")}
                  </h2>
                  <p className="section-copy">
                    {t(
                      "AI Operator tashkilotlarning mijozlarga xizmat ko‘rsatishini sodda, ishonchli va qulay qilish uchun yaratilmoqda. Har bir biznes o‘z ma’lumotlariga tayanuvchi, o‘ziga mos aqlli yordamchiga ega bo‘lishi kerak.",
                      "AI Operator is being built to make customer service simple, reliable, and accessible. Every business deserves an intelligent assistant grounded in its own knowledge.",
                      "AI Operator создаётся для простого, надёжного и доступного обслуживания клиентов. Каждый бизнес заслуживает помощника на основе собственных знаний.",
                    )}
                  </p>
                </div>
                <div>
                  <h2 className="mb-5 text-2xl font-bold">
                    {t("Kimlar uchun?", "Who is it for?", "Для кого?")}
                  </h2>
                  <p className="section-copy">
                    {t(
                      "Ta’lim va tibbiyot markazlari, universitetlar, maktablar, Mono markazlar, kompaniyalar, onlayn do‘konlar hamda xizmat ko‘rsatuvchi tashkilotlar uchun.",
                      "Education and medical centers, universities, schools, Mono Centers, companies, online stores, and service organizations.",
                      "Учебные и медицинские центры, университеты, школы, моноцентры, компании, онлайн-магазины и сервисные организации.",
                    )}
                  </p>
                </div>
              </div>
              <div className="mt-14">
                <Features />
              </div>
            </>
          )}
        </div>
      </main>
      <PublicFooter />
    </>
  );
}
