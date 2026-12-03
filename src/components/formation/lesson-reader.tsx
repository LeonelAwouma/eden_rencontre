"use client";

import { useMemberHeader } from "@/components/dashboard/member-chrome";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, Clock, Compass, Feather, HelpCircle,
  Lightbulb, RotateCcw, Target, X, BookOpenCheck, Quote, Eye, ArrowDown, MessagesSquare,
  ClipboardList, Info, TriangleAlert, Lock, PartyPopper,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Monogram } from "@/components/ornaments";
import { RichText, Words, SpeechWordsProvider, frenchSpacing } from "./rich-text";
import { SpeechPlayer } from "./speech-player";
import { PosterFigure } from "./poster";
import { useFormationProgress } from "@/lib/formation/progress";
import { FORMATION_BASE_PATH, ADMIN_LESSON_PREVIEW_PATH } from "@/lib/formation/paths";
import { isPillarUnlockedLight, blockingPillarMeta, nextPillarMeta, resumeLessonSlug, requiredPillarsLight } from "@/lib/formation/structure";
import type { PillarMeta } from "@/lib/formation/structure";
import type { Lesson, LessonBlock, Pillar } from "@/lib/formation/types";
import { useFormationLocale } from "@/lib/formation/ui";

/* ─────────────────────────── Blocs de texte ─────────────────────────── */

export function Blocks({ blocks }: { blocks: LessonBlock[] }) {
  const { ui } = useFormationLocale();
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "p":
            return <p key={i}><RichText text={b.text} /></p>;
          case "verse":
            return (
              <figure key={i} className="my-8 relative pl-6 sm:pl-8 border-l-2 border-primary/40">
                <Quote aria-hidden className="absolute -left-3 -top-1 w-6 h-6 p-1 rounded-full bg-background text-primary/70" />
                <blockquote className="font-headline italic text-[20px] sm:text-[22px] leading-snug text-foreground">
                  <Words text={ui.quote(b.text)} />
                </blockquote>
                <figcaption className="mt-2 text-[13px] font-semibold tracking-wide text-primary"><Words text={b.ref} /></figcaption>
              </figure>
            );
          case "points":
            return (
              <ul key={i} className="space-y-4 my-6">
                {b.items.map((it, j) => (
                  <li key={j} className="eden-leaf-bullet">
                    <strong className="font-semibold text-foreground"><Words text={it.lead} /></strong>{" "}
                    <RichText text={it.text} />
                  </li>
                ))}
              </ul>
            );
          case "steps":
            return (
              <ol key={i} className="space-y-3 my-6">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-3.5">
                    <span className="w-7 h-7 mt-0.5 rounded-full bg-primary text-white text-[13px] font-bold flex items-center justify-center shrink-0">{j + 1}</span>
                    <span><RichText text={it} /></span>
                  </li>
                ))}
              </ol>
            );
          case "authorQuote":
            return (
              <figure key={i} className="my-8 rounded-r-2xl border-l-2 border-[#C9A24A]/70 bg-[#FBF7EC] px-5 py-4 sm:px-6">
                <blockquote className="italic text-[16.5px] sm:text-[17px] leading-relaxed text-[#3F3A2E]">
                  <Words text={ui.quote(b.text)} />
                </blockquote>
                <figcaption className="mt-2 text-[13px] font-semibold text-[#6E4A00]">— <RichText text={b.author} /></figcaption>
              </figure>
            );
          case "table":
            if (b.variant === "compare") return <CompareTable key={i} head={b.head} rows={b.rows} />;
            return (
              <div key={i} className="my-6">
                {/* Grand écran : tableau */}
                <div className="hidden sm:block rounded-2xl border border-border overflow-hidden">
                <table className="w-full border-collapse text-[15px] leading-snug">
                  <thead>
                    <tr className="bg-primary/[0.08] text-left">
                      {b.head.map((h, j) => <th key={j} scope="col" className="px-4 py-3 text-[12px] font-bold uppercase tracking-[0.12em] text-primary"><Words text={h} /></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className="border-t border-border bg-card align-top">
                        {row.map((cell, c) => (
                          c === 0
                            ? <th key={c} scope="row" className="px-4 py-3.5 text-left font-semibold text-foreground whitespace-nowrap"><Words text={cell} /></th>
                            : <td key={c} className="px-4 py-3.5 text-[#3F4A43]"><RichText text={cell} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {/* Mobile : une carte par ligne */}
                <div className="sm:hidden space-y-3">
                  {b.rows.map((row, r) => (
                    <div key={r} className="rounded-2xl border border-border bg-card px-4 py-3.5 text-[15px] leading-snug">
                      <p className="font-semibold text-foreground"><Words text={row[0]} /></p>
                      {row.slice(1).map((cell, c) => (
                        <p key={c} className="mt-2 text-[#3F4A43]">
                          <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-primary mb-0.5"><Words text={b.head[c + 1]} /></span>
                          <RichText text={cell} />
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            );
          case "callout": {
            const warning = b.tone === "warning", neutral = b.tone === "neutral";
            const Icon = warning ? TriangleAlert : Info;
            return (
              <aside key={i} className={cn("my-8 rounded-2xl border px-5 py-5 sm:px-6",
                warning ? "border-[#E2C9A6] bg-[#FBF3E8]" : neutral ? "border-border bg-card" : "border-primary/20 bg-primary/[0.06]")}>
                {b.title && (
                  <p className={cn("flex items-start gap-2.5 font-semibold text-[16px] leading-snug mb-3", warning ? "text-[#6E4A00]" : "text-foreground", neutral && "font-headline text-[19px] font-bold")}>
                    {!neutral && <Icon className={cn("w-5 h-5 shrink-0 mt-0.5", warning ? "text-[#8A5A00]" : "text-primary")} />}
                    <span><RichText text={b.title} /></span>
                  </p>
                )}
                <div className="space-y-4 text-[16px] leading-[1.7]"><Blocks blocks={b.blocks} /></div>
              </aside>
            );
          }
          case "titledSteps":
            return (
              <ol key={i} className="my-6 space-y-3">
                {b.items.map((it, j) => (
                  <li key={j} className="flex gap-4 rounded-2xl border border-border bg-card px-5 py-4">
                    <span className="w-8 h-8 mt-0.5 rounded-full bg-primary text-white text-[14px] font-bold flex items-center justify-center shrink-0">{j + 1}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-foreground leading-snug"><RichText text={it.title} /></span>
                      <span className="block mt-1.5 text-[16px] leading-[1.7] text-[#3F4A43]"><RichText text={it.text} /></span>
                    </span>
                  </li>
                ))}
              </ol>
            );
          case "worksheet":
            return (
              <section key={i} className="my-10 rounded-3xl border-2 border-primary/25 bg-card px-5 py-6 sm:px-7 sm:py-7">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">{ui.worksheet}</p>
                <p className="mt-1.5 flex items-start gap-2.5 font-headline text-[21px] sm:text-[23px] font-bold leading-snug text-foreground">
                  <ClipboardList className="w-6 h-6 text-primary shrink-0 mt-0.5" /> <span><RichText text={b.title} /></span>
                </p>
                {b.intro && <p className="mt-3 italic text-[15.5px] leading-relaxed text-[#56615A]"><RichText text={b.intro} /></p>}
                <div className="mt-5 space-y-5">
                  {b.sections.map((sec, j) => (
                    <div key={j} className="rounded-2xl bg-primary/[0.05] px-4 py-4 sm:px-5">
                      <p className="text-[14.5px] font-bold text-foreground"><RichText text={sec.title} /></p>
                      {sec.intro && <p className="mt-1.5 text-[14.5px] italic text-[#56615A]"><RichText text={sec.intro} /></p>}
                      <ol className="mt-2.5 space-y-2.5 text-[15.5px] leading-relaxed text-[#3F4A43]">
                        {sec.items.map((it, k) => (
                          <li key={k} className="flex gap-2.5">
                            <span className="text-primary font-bold shrink-0">{k + 1}.</span>
                            <span><RichText text={it} /></span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-[13px] text-[#56615A]">{ui.worksheetHint}</p>
              </section>
            );
        }
      })}
    </>
  );
}

/**
 * « Diagnostic miroir » : la posture à éviter (colonne 1) face à la posture
 * mûre (colonne 2), ligne par ligne. Sur mobile, une carte par ligne.
 */
function CompareTable({ head, rows }: { head: string[]; rows: string[][] }) {
  const Label = ({ col, children }: { col: number; children: React.ReactNode }) => (
    <span className={cn("inline-flex items-start gap-1.5 font-bold", col === 0 ? "text-[#8A5A00]" : "text-primary")}>
      {col === 0 ? <X className="w-4 h-4 shrink-0 mt-px" /> : <Check className="w-4 h-4 shrink-0 mt-px" />}
      <span>{children}</span>
    </span>
  );
  return (
    <div className="my-6">
      <div className="hidden sm:block rounded-2xl border border-border overflow-hidden">
        <table className="w-full table-fixed border-collapse text-[15px] leading-snug">
          <thead>
            <tr className="text-left text-[13px]">
              <th scope="col" className="px-4 py-3 bg-[#FBF3E8]"><Label col={0}>{head[0]}</Label></th>
              <th scope="col" className="px-4 py-3 bg-primary/[0.08] border-l border-border"><Label col={1}>{head[1]}</Label></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-t border-border bg-card align-top">
                <td className="px-4 py-3.5 text-[#56615A]"><RichText text={row[0]} /></td>
                <td className="px-4 py-3.5 text-foreground border-l border-border"><RichText text={row[1]} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sm:hidden space-y-3">
        {rows.map((row, r) => (
          <div key={r} className="rounded-2xl border border-border bg-card overflow-hidden text-[15px] leading-snug">
            <p className="px-4 py-3 bg-[#FBF3E8] text-[#56615A]">
              <span className="block text-[12px] mb-1"><Label col={0}>{head[0]}</Label></span>
              <RichText text={row[0]} />
            </p>
            <p className="px-4 py-3 bg-primary/[0.06] text-foreground">
              <span className="block text-[12px] mb-1"><Label col={1}>{head[1]}</Label></span>
              <RichText text={row[1]} />
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Empêche la copie du contenu pédagogique (Ctrl+C, clic droit → Copier, menu
 * Édition). Le champ de réflexion personnelle reste copiable : il porte
 * `data-copyable`, et l'événement `copy` remonte jusqu'ici par bulles — on le
 * laisse donc passer quand il en vient. Ceci ne protège pas contre l'affichage
 * de la page source ou les outils de développement, qui restent hors de portée
 * de toute page web côté client.
 */
export function preventContentCopy(e: React.ClipboardEvent) {
  if ((e.target as HTMLElement).closest("[data-copyable]")) return;
  e.preventDefault();
}

export function SectionTitle({ id, eyebrow, children }: { id: string; eyebrow?: string; children: React.ReactNode }) {
  return (
    <header id={id} className="scroll-mt-28 mt-14 mb-5">
      {eyebrow && <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary mb-2">{eyebrow}</p>}
      <h2 className="font-headline text-[26px] sm:text-[30px] font-bold text-foreground leading-tight">{children}</h2>
    </header>
  );
}

/* ─────────────────────────── Quiz ─────────────────────────── */

function Quiz({ lesson, answers, onAnswer, onReset }: {
  lesson: Lesson; answers: Record<number, number>;
  onAnswer: (q: number, o: number) => void; onReset: () => void;
}) {
  const { ui } = useFormationLocale();
  const answered = Object.keys(answers).length;
  const correct = lesson.quiz.filter((q, i) => answers[i] === q.answer).length;
  const done = answered === lesson.quiz.length;

  return (
    <div className="space-y-5 not-prose">
      {lesson.quiz.map((q, qi) => {
        const chosen = answers[qi];
        const isAnswered = chosen !== undefined;
        return (
          <fieldset key={qi} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <legend className="sr-only">{ui.question(qi + 1)}</legend>
            <p className="flex gap-3 text-[16px] font-semibold text-foreground leading-snug">
              <span className="w-7 h-7 rounded-full bg-primary/10 text-primary text-[13px] font-bold flex items-center justify-center shrink-0">{qi + 1}</span>
              {frenchSpacing(q.question)}
            </p>
            <div className="mt-4 space-y-2" role="radiogroup" aria-label={ui.answersFor(qi + 1)}>
              {q.options.map((opt, oi) => {
                const isRight = oi === q.answer;
                const isChosen = chosen === oi;
                return (
                  <button key={oi} type="button" role="radio" aria-checked={isChosen} disabled={isAnswered}
                    onClick={() => onAnswer(qi, oi)}
                    className={cn(
                      "w-full flex items-start gap-3 text-left px-4 py-3 rounded-xl border text-[15px] leading-snug transition-colors",
                      !isAnswered && "border-border hover:border-primary/50 hover:bg-primary/5 cursor-pointer",
                      isAnswered && isRight && "border-primary bg-primary/10 text-foreground",
                      isAnswered && isChosen && !isRight && "border-[#B42318]/50 bg-[#B42318]/5 text-foreground",
                      isAnswered && !isRight && !isChosen && "border-border opacity-60",
                    )}>
                    <span className={cn(
                      "w-6 h-6 rounded-full border text-[12px] font-bold flex items-center justify-center shrink-0 mt-px",
                      isAnswered && isRight ? "bg-primary border-primary text-white"
                        : isAnswered && isChosen ? "bg-[#B42318] border-[#B42318] text-white"
                        : "border-[#B8B2A7] text-[#56615A]",
                    )}>
                      {isAnswered && isRight ? <Check className="w-3.5 h-3.5" /> : isAnswered && isChosen ? <X className="w-3.5 h-3.5" /> : String.fromCharCode(65 + oi)}
                    </span>
                    <span>{frenchSpacing(opt)}</span>
                  </button>
                );
              })}
            </div>
            <div aria-live="polite">
              {isAnswered && (
                <div className="mt-4 flex gap-3 rounded-xl bg-[#F6F3EA] px-4 py-3.5">
                  <Lightbulb className="w-5 h-5 text-[#8A5A00] shrink-0 mt-0.5" />
                  <p className="text-[14.5px] leading-relaxed text-[#3F4A43]">
                    <strong className="text-foreground">
                      {chosen === q.answer ? ui.right : ui.expected(String.fromCharCode(65 + q.answer))}
                    </strong>
                    <span className="font-semibold text-[#8A5A00]">{ui.insight}</span>{frenchSpacing(q.explanation)}
                  </p>
                </div>
              )}
            </div>
          </fieldset>
        );
      })}

      {answered > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-5 py-4">
          <p className="text-[15px] text-foreground">
            {done
              ? <><strong>{ui.score(correct, lesson.quiz.length)}</strong> {correct === lesson.quiz.length ? ui.scorePerfect : ui.scoreRetry}</>
              : <>{ui.answeredOf(answered, lesson.quiz.length)}</>}
          </p>
          <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">
            <RotateCcw className="w-3.5 h-3.5" /> {ui.restart}
          </button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── Réflexion ─────────────────────────── */

function Reflection({ lesson, value, onSave }: { lesson: Lesson; value: string; onSave: (t: string) => void }) {
  const { ui } = useFormationLocale();
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setText(value); }, [value]);

  const change = (t: string) => {
    setText(t); setSaved(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { onSave(t); setSaved(true); }, 600);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
      <p className="text-[16px] leading-relaxed text-foreground"><RichText text={lesson.reflection.prompt} /></p>
      <label htmlFor={`reflexion-${lesson.slug}`} className="block mt-5 text-[13px] font-semibold text-foreground">{ui.reflectionLabel}</label>
      <textarea id={`reflexion-${lesson.slug}`} value={text} onChange={(e) => change(e.target.value)} rows={6}
        placeholder={ui.reflectionPlaceholder}
        data-copyable
        className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-[15px] leading-relaxed text-foreground placeholder:text-[#7A847D] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 resize-y select-text"
        style={{ WebkitUserSelect: "text" } as React.CSSProperties} />
      <p className="mt-2 text-[12.5px] text-[#56615A] flex items-center gap-1.5">
        {saved ? <><CheckCircle2 className="w-3.5 h-3.5 text-primary" /> {ui.saved}</> : <>{ui.autosave}</>}
        <span aria-hidden>·</span> {ui.deviceOnly}
      </p>
    </div>
  );
}

/* ─────────────────────────── Lecteur ─────────────────────────── */

/**
 * `preview` : aperçu depuis l'admin. Même rendu que pour les membres, mais les
 * liens restent dans l'admin et rien n'est enregistré (quiz, réflexion, progression).
 */
export function LessonReader({ lesson: lessonFr, pillar: pillarFr, previous: previousFr, next: nextFr, preview = false }: {
  lesson: Lesson; pillar: Pillar; previous: Lesson | null; next: Lesson | null; preview?: boolean;
}) {
  // Même leçon (même slug) dans la langue de l'interface ; progression commune aux deux langues.
  // Ce lecteur a son propre en-tête (progression, pastilles de leçons) : pas de doublon avec l'en-tête partagé.
  // Sans effet hors de l'espace membre (aperçu admin).
  useMemberHeader({ hidden: true });
  const { localize, ui, formation, lang } = useFormationLocale();
  const lesson = localize(lessonFr), pillar = localize(pillarFr), previous = localize(previousFr), next = localize(nextFr);
  const { progress, ready, synced, setCompleted, answer, resetQuiz, saveReflection, savePosition } = useFormationProgress({ persist: !preview });
  const basePath = preview ? ADMIN_LESSON_PREVIEW_PATH : FORMATION_BASE_PATH;
  // Retour : la liste des leçons de la formation (Académie → Bâtir sur le roc → leçon).
  const homeHref = preview ? ADMIN_LESSON_PREVIEW_PATH : FORMATION_BASE_PATH;
  const [scroll, setScroll] = useState(0);
  const isDone = progress.completed.includes(lesson.slug);
  // Déblocage progressif : un pilier s'ouvre quand le précédent est terminé. L'aperçu admin
  // n'est jamais verrouillé, et rien ne l'est avant que la progression de la fiche ait été récupérée.
  // Métadonnées légères (src/lib/formation/structure.ts) : ces fonctions ne portent jamais
  // le corps des leçons, contrairement à l'ancien import depuis batir-sur-le-roc.ts.
  const locked = !preview && ready && synced && !isPillarUnlockedLight(pillar.number, progress.completed);
  // Fin de pilier : la leçon courante compte comme lue (l'atteindre la marque terminée).
  const isLastOfPillar = pillar.lessons[pillar.lessons.length - 1]?.slug === lesson.slug;
  const following = isLastOfPillar ? nextPillarMeta(pillar.number, lang) : null;
  const readSoFar = [...progress.completed, lesson.slug];
  const leftInPillar = pillar.lessons.filter((l) => !readSoFar.includes(l.slug));
  const nextOpen = preview || !following || isPillarUnlockedLight(following.number, readSoFar);
  const answers = progress.quiz[lesson.slug] || {};

  // ── Sauvegarde au fil de la lecture ──────────────────────────
  // Position de défilement enregistrée régulièrement (et à la sortie de la page) ;
  // la leçon devient « terminée » dès que le lecteur atteint sa fin.
  const savePositionRef = useRef(savePosition);
  savePositionRef.current = savePosition;
  const lastSaved = useRef({ at: 0, ratio: -1 });
  const ratioRef = useRef(0);
  // Rien n'est écrit avant d'avoir lu la position enregistrée : sinon le premier
  // calcul (haut de page) effacerait l'endroit où reprendre.
  const canSave = useRef(false);
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // Texte dont les mots sont surlignés pendant l'écoute de la version audio (leçons qui en ont une).
  const contentRef = useRef<HTMLElement>(null);
  // Surlignage mot à mot : seulement quand l'audio lit le texte (avec transcription), pas pour un résumé.
  const speechOn = !!lesson.audio?.transcript;
  // Une seule complétion automatique par visite : si le membre la retire, on la respecte.
  const autoCompleted = useRef(false);

  useEffect(() => {
    const ratioNow = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      return max > 0 ? Math.min(1, h.scrollTop / max) : 0;
    };
    canSave.current = false;
    const persistNow = (force = false) => {
      if (!canSave.current) return;
      const r = ratioRef.current, last = lastSaved.current, now = Date.now();
      if (force || (now - last.at > 1500 && Math.abs(r - last.ratio) >= 0.02)) {
        lastSaved.current = { at: now, ratio: r };
        savePositionRef.current(lesson.slug, r);
      }
    };
    const onScroll = () => { ratioRef.current = ratioNow(); setScroll(ratioRef.current); persistNow(); };
    const onLeave = () => persistNow(true);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onLeave);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onLeave);
      onLeave(); // changement de leçon sans rechargement
    };
  }, [lesson.slug]);

  // À l'ouverture : proposer de reprendre là où la lecture s'était arrêtée.
  useEffect(() => {
    if (!ready || !synced || locked) return; // leçon verrouillée : ni position ni « leçon en cours »
    const saved = progress.positions[lesson.slug];
    setResumeAt(!progress.completed.includes(lesson.slug) && saved > 0.05 && saved < 0.95 ? saved : null);
    autoCompleted.current = false;
    lastSaved.current = { at: 0, ratio: -1 };
    savePositionRef.current(lesson.slug, saved ?? 0); // mémorise la leçon en cours
    canSave.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par leçon, quand la progression est chargée
  }, [ready, synced, locked, lesson.slug]);

  useEffect(() => {
    if (resumeAt !== null && scroll >= resumeAt - 0.02) setResumeAt(null);
  }, [scroll, resumeAt]);

  const resume = () => {
    if (resumeAt === null) return;
    const h = document.documentElement;
    window.scrollTo({ top: resumeAt * (h.scrollHeight - h.clientHeight), behavior: "smooth" });
    setResumeAt(null);
  };

  useEffect(() => {
    const el = endRef.current;
    if (!el || !ready || !synced || locked) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !autoCompleted.current) {
        autoCompleted.current = true;
        if (!isDone) setCompleted(lesson.slug, true);
      }
    }, { threshold: 0.6 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ready, synced, locked, lesson.slug, isDone, setCompleted]);

  if (locked) return <LockedPillar pillar={pillar} completed={progress.completed} />;

  const toc = [
    { id: "introduction", label: ui.introduction },
    ...lesson.parts.map((p, i) => ({ id: `partie-${i + 1}`, label: p.heading })),
    ...(lesson.caseStudy ? [{ id: "cas-pratique", label: ui.caseStudy }] : []),
    ...(lesson.compass ? [{ id: "boussole", label: lesson.compass.title }] : []),
    { id: "validation", label: ui.quizEyebrow },
    { id: "reflexion", label: lesson.reflection.title },
  ];

  return (
    <div className="eden-public min-h-screen bg-background text-foreground">
      {preview && (
        <div className="bg-[#2E4A36] text-white text-[13px]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2">
            <Eye className="w-4 h-4 shrink-0" />
            <p className="min-w-0 flex-1"><strong>{ui.previewBanner}</strong><span className="hidden sm:inline">{ui.previewBannerDetail}</span></p>
            <Link href={ADMIN_LESSON_PREVIEW_PATH} className="shrink-0 font-semibold underline underline-offset-2 hover:no-underline">{ui.backToLessons}</Link>
          </div>
        </div>
      )}
      {/* En-tête de lecture */}
      <header className="sticky top-0 z-40 bg-background/90 backdrop-blur-xl border-b border-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-3">
          <Link href={homeHref} className="flex items-center gap-2 min-w-0 text-[14px] font-semibold text-foreground hover:text-primary transition-colors">
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <Monogram className="w-7 h-6 text-primary shrink-0 hidden sm:block" />
            <span className="truncate">{formation.title}</span>
          </Link>
          <nav aria-label={ui.pillarNav(pillar.number)} className="ml-auto hidden md:flex items-center gap-1.5">
            {pillar.lessons.map((l) => {
              const current = l.slug === lesson.slug;
              const done = progress.completed.includes(l.slug);
              return (
                <Link key={l.slug} href={`${basePath}/${l.slug}`} aria-current={current ? "page" : undefined}
                  title={ui.lessonTooltip(l.number, l.title, done)}
                  className={cn("h-7 min-w-7 px-1.5 rounded-full text-[12px] font-bold flex items-center justify-center border transition-colors",
                    current ? "bg-primary border-primary text-white"
                      : done ? "bg-primary/10 border-primary/30 text-primary"
                      : "border-border text-[#56615A] hover:border-primary/40")}>
                  {done && !current ? <Check className="w-3.5 h-3.5" /> : l.number}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="h-[3px] bg-transparent" aria-hidden>
          <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${scroll * 100}%` }} />
        </div>
      </header>

      {lesson.poster ? (
        /* Affiche de la leçon — entière, jamais recadrée : son texte fait partie de l'image */
        <div className="max-w-6xl mx-auto px-4 pt-5 sm:px-6 sm:pt-8">
          <PosterFigure poster={lesson.poster} priority
            className={cn("mx-auto", lesson.poster.width > lesson.poster.height ? "max-w-[920px]" : "max-w-[560px]")}
            sizes={lesson.poster.width > lesson.poster.height ? "(min-width: 960px) 920px, 100vw" : "(min-width: 600px) 560px, 100vw"} />
        </div>
      ) : (
        /* Image de la leçon — nette jusqu'au bord, sans voile */
        <div className="max-w-6xl mx-auto sm:px-6 sm:pt-6">
          <div className="relative w-full aspect-[16/9] sm:aspect-[21/9] sm:rounded-3xl overflow-hidden bg-muted">
            <Image src={lesson.image.src} alt={lesson.image.alt} fill priority sizes="(min-width: 1152px) 1104px, 100vw"
              className="object-cover" style={{ objectPosition: lesson.image.position || "center" }} />
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-14">
        <article ref={contentRef} className="max-w-[68ch] mx-auto lg:mx-0 lg:ml-auto w-full pb-20">
          {/* Titre */}
          <div className="pt-8 sm:pt-10">
            <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-primary">
              {ui.pillarEyebrow(pillar.number, pillar.title)}
            </p>
            <h1 className="mt-3 font-headline text-[34px] sm:text-[44px] font-bold leading-[1.08] tracking-tight text-foreground">
              <span className="block text-[18px] sm:text-[20px] font-semibold text-[#56615A] mb-1.5 tracking-normal">{ui.lessonLabel(lesson.number)}</span>
              <SpeechWordsProvider value={speechOn}><Words text={lesson.title} /></SpeechWordsProvider>
            </h1>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13.5px] text-[#56615A]">
              <span className="inline-flex items-center gap-1.5"><Clock className="w-4 h-4" /> {ui.readingTime(lesson.readingMinutes)}</span>
              <span className="inline-flex items-center gap-1.5"><HelpCircle className="w-4 h-4" /> {ui.questionsCount(lesson.quiz.length)}</span>
              {ready && isDone && <span className="inline-flex items-center gap-1.5 font-semibold text-primary"><CheckCircle2 className="w-4 h-4" /> {ui.lessonCompleted}</span>}
            </div>
          </div>

          {lesson.audio && (
            <SpeechPlayer key={lesson.slug} src={lesson.audio.src} transcriptSrc={lesson.audio.transcript} summary={lesson.audio.summary} rootRef={contentRef}
              title={`${ui.lessonLabel(lesson.number)} — ${lesson.title}`} />
          )}

          <div
            className="mt-8 space-y-5 text-[17px] sm:text-[18px] leading-[1.75] text-[#2E3A33] select-none"
            style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" } as React.CSSProperties}
            onCopy={preventContentCopy} onCut={preventContentCopy}
          >
            <SpeechWordsProvider value={speechOn}>
            <SectionTitle id="introduction" eyebrow={ui.introduction}><Words text={lesson.intro.heading} /></SectionTitle>
            <Blocks blocks={lesson.intro.blocks} />

            {lesson.objective && (
              <aside className="my-8 flex gap-4 rounded-2xl bg-primary/[0.07] border border-primary/20 px-5 py-4">
                <Target className="w-5 h-5 text-primary shrink-0 mt-1" />
                <p className="text-[16px] leading-relaxed">
                  <strong className="block text-[12px] font-bold uppercase tracking-[0.16em] text-primary mb-1">{ui.objective}</strong>
                  <Words text={lesson.objective} />
                </p>
              </aside>
            )}

            {lesson.parts.map((part, i) => (
              <section key={i}>
                <SectionTitle id={`partie-${i + 1}`} eyebrow={ui.part(i + 1)}><Words text={part.heading} /></SectionTitle>
                <div className="space-y-5"><Blocks blocks={part.blocks} /></div>
              </section>
            ))}

            {/* Cas pratique */}
            {lesson.caseStudy && (
            <section>
              <SectionTitle id="cas-pratique" eyebrow={ui.caseStudy}><Words text={lesson.caseStudy.title} /></SectionTitle>
              <p className="text-[#3F4A43]"><RichText text={lesson.caseStudy.context} /></p>
              <div className="mt-5 grid gap-3">
                {lesson.caseStudy.responses.map((r, i) => (
                  <div key={i} className={cn("rounded-2xl border px-5 py-4 text-[16px] leading-relaxed",
                    r.right ? "border-primary/40 bg-primary/[0.07]" : "border-border bg-card")}>
                    <p className={cn("flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.14em] mb-1.5",
                      r.right ? "text-primary" : "text-[#6B746E]")}>
                      {r.right ? <CheckCircle2 className="w-4 h-4" /> : <X className="w-4 h-4" />}
                      {r.label}{r.right && ` · ${ui.thePractice}`}
                    </p>
                    <p className="text-foreground"><RichText text={r.text} /></p>
                  </div>
                ))}
              </div>
            </section>
            )}

            {/* Boussole */}
            {lesson.compass && (
            <section>
              <div id="boussole" className="scroll-mt-28 mt-14 rounded-3xl border border-[#D9C9A3] bg-[#FBF7EC] px-6 py-6 sm:px-8 sm:py-7">
                <p className="flex items-center gap-2.5 font-headline text-[22px] font-bold text-[#6E4A00]">
                  <Compass className="w-5 h-5" /> <Words text={lesson.compass.title} />
                </p>
                <div className="mt-3 space-y-4 text-[16.5px] leading-[1.75] text-[#3F3A2E]"><Blocks blocks={lesson.compass.blocks} /></div>
              </div>
            </section>
            )}
            </SpeechWordsProvider>

            {/* Validation des acquis */}
            <section>
              <SectionTitle id="validation" eyebrow={ui.quizEyebrow}>{ui.quizTitle}</SectionTitle>
              <p className="text-[#3F4A43] mb-6">{lesson.quizIntro}</p>
              <Quiz lesson={lesson} answers={answers}
                onAnswer={(q, o) => answer(lesson.slug, q, o)} onReset={() => resetQuiz(lesson.slug)} />
            </section>

            {/* Réflexion */}
            <section>
              <SectionTitle id="reflexion" eyebrow={ui.goFurther}>
                <span className="inline-flex items-center gap-2.5"><Feather className="w-6 h-6 text-primary" /> {lesson.reflection.title}</span>
              </SectionTitle>
              <Reflection lesson={lesson} value={progress.reflections[lesson.slug] || ""} onSave={(t) => saveReflection(lesson.slug, t)} />
            </section>

            {/* Forum : les discussions des membres sur cette leçon */}
            {!preview && (
              <Link href={`/dashboard/forum?lecon=${lesson.slug}`}
                className="group flex items-center gap-4 rounded-2xl border border-border bg-card px-5 py-4 hover:border-primary/40 transition-colors">
                <span className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><MessagesSquare className="w-5 h-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-foreground group-hover:text-primary">{ui.forumTitle}</span>
                  <span className="block text-[13.5px] text-[#56615A]">{ui.forumLessonDesc(lesson.number)}</span>
                </span>
                <ArrowRight className="w-4 h-4 text-primary shrink-0" />
              </Link>
            )}

            {/* Fin de leçon — l'atteindre marque la leçon comme terminée */}
            <div ref={endRef} className="mt-14 rounded-3xl border border-border bg-card p-6 sm:p-8 text-center">
              <BookOpenCheck className="w-8 h-8 text-primary mx-auto" />
              <p className="mt-3 font-headline text-[22px] font-bold text-foreground">
                {isDone ? ui.lessonCompleted : ui.youReadIt}
              </p>
              <p className="mt-1 text-[15px] text-[#56615A]">
                {isDone
                  ? (preview ? ui.previewHint : ui.doneHint)
                  : ui.markHint}
              </p>
              <div className="mt-5 flex items-center justify-center">
                <button type="button" onClick={() => setCompleted(lesson.slug, !isDone)}
                  className={cn("inline-flex items-center gap-2 h-11 px-5 rounded-full text-[14px] font-bold transition-colors",
                    isDone ? "border border-border text-foreground hover:bg-muted" : "bg-primary text-white hover:bg-primary/90")}>
                  {isDone ? <><RotateCcw className="w-4 h-4" /> {ui.markUndone}</> : <><Check className="w-4 h-4" /> {ui.markDone}</>}
                </button>
              </div>
            </div>

            {/* Fin de pilier : proposer le pilier suivant */}
            {isLastOfPillar && (
              <PillarEnd pillar={pillar} following={following} left={leftInPillar} basePath={basePath} homeHref={homeHref}
                onContinue={() => !isDone && setCompleted(lesson.slug, true)} />
            )}

            {/* Navigation entre leçons */}
            <nav aria-label={ui.neighbours} className="mt-8 grid sm:grid-cols-2 gap-3">
              {previous ? (
                <LessonLink lesson={previous} direction="previous" basePath={basePath} />
              ) : <span className="hidden sm:block" />}
              {next && nextOpen ? (
                <LessonLink lesson={next} direction="next" basePath={basePath} onNavigate={() => !isDone && setCompleted(lesson.slug, true)} />
              ) : (
                <Link href={homeHref} className="group flex items-center justify-end gap-3 rounded-2xl border border-border bg-card p-4 text-right hover:border-primary/40">
                  <span>
                    <span className="block text-[12px] font-semibold text-[#56615A]">{ui.endOfPillar(pillar.number)}</span>
                    <span className="block text-[15px] font-semibold text-foreground group-hover:text-primary">{ui.backToCourse}</span>
                  </span>
                  <ArrowRight className="w-5 h-5 text-primary" />
                </Link>
              )}
            </nav>
          </div>
        </article>

        {/* Sommaire (grand écran) */}
        <aside className="hidden lg:block">
          <nav aria-label={ui.onThisPage} className="sticky top-28 pt-10">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#56615A] mb-3">{ui.onThisPage}</p>
            <ol className="space-y-1 border-l border-border">
              {toc.map((t) => (
                <li key={t.id}>
                  <a href={`#${t.id}`} className="block -ml-px pl-4 py-1.5 border-l-2 border-transparent text-[13px] leading-snug text-[#56615A] hover:text-primary hover:border-primary/60 transition-colors">
                    {t.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
      </div>

      {/* Reprendre la lecture là où elle s'était arrêtée */}
      {resumeAt !== null && (
        <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-[#2E4A36] text-white shadow-lg pl-1 pr-1.5 py-1">
            <button type="button" onClick={resume} className="inline-flex items-center gap-2 h-9 px-4 rounded-full text-[14px] font-semibold hover:bg-white/10">
              <ArrowDown className="w-4 h-4" /> {ui.resumeReading(Math.round(resumeAt * 100))}
            </button>
            <button type="button" onClick={() => setResumeAt(null)} aria-label={ui.hide} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Fin de la dernière leçon d'un pilier : félicitations et passage au pilier suivant. */
function PillarEnd({ pillar, following, left, basePath, homeHref, onContinue }: {
  pillar: Pillar; following: PillarMeta | null; left: Lesson[]; basePath: string; homeHref: string; onContinue: () => void;
}) {
  const { ui } = useFormationLocale();
  if (left.length > 0) {
    return (
      <aside className="mt-8 rounded-3xl border border-[#E2C9A6] bg-[#FBF3E8] p-6 sm:p-7">
        <p className="font-headline text-[21px] font-bold text-[#6E4A00]">{ui.pillarAlmostTitle(pillar.number)}</p>
        <p className="mt-1.5 text-[15px] leading-relaxed text-[#3F3A2E]">
          {following ? ui.pillarAlmostDesc(left.length, following.number) : ui.markHint}
        </p>
        <Link href={`${basePath}/${left[0].slug}`} className="mt-4 inline-flex items-center gap-2 h-11 px-5 rounded-full bg-primary text-white text-[14px] font-bold hover:bg-primary/90">
          {ui.readLesson(left[0].number)} <ArrowRight className="w-4 h-4" />
        </Link>
      </aside>
    );
  }
  const first = following?.lessons[0];
  return (
    <aside className="mt-8 rounded-3xl border border-primary/30 bg-primary/[0.06] overflow-hidden">
      <div className={cn("grid", following?.card && "sm:grid-cols-[minmax(0,1fr)_220px]")}>
        <div className="p-6 sm:p-8">
          <p className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.18em] text-primary">
            <PartyPopper className="w-4 h-4" /> {ui.pillarCompleteEyebrow(pillar.number)}
          </p>
          <p className="mt-2 font-headline text-[24px] sm:text-[26px] font-bold leading-tight text-foreground">
            {following ? ui.pillarCompleteTitle : ui.lastPillarDoneTitle}
          </p>
          <p className="mt-2 text-[15.5px] leading-relaxed text-[#3F4A43]">
            {following ? ui.pillarCompleteDesc(following.number, following.title) : ui.lastPillarDoneDesc}
          </p>
          {following && first ? (
            <Link href={`${basePath}/${first.slug}`} onClick={onContinue}
              className="mt-5 inline-flex items-center gap-2 h-12 px-6 rounded-full bg-primary text-white text-[15px] font-bold hover:bg-primary/90">
              {ui.goToPillar(following.number)} <ArrowRight className="w-4 h-4" />
            </Link>
          ) : (
            <Link href={homeHref} className="mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-full border border-border bg-card text-[14px] font-bold text-foreground hover:border-primary/40">
              {ui.backToCourse} <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
        {following?.card && (
          <span className="relative hidden sm:block bg-muted">
            <Image src={following.card} alt="" fill sizes="220px" className="object-cover" />
          </span>
        )}
      </div>
    </aside>
  );
}

/** Leçon d'un pilier encore fermé (ouverte par son adresse) : on renvoie vers le pilier à terminer. */
function LockedPillar({ pillar, completed }: { pillar: Pillar; completed: string[] }) {
  // Ce lecteur a son propre en-tête (progression, pastilles de leçons) : pas de doublon avec l'en-tête partagé.
  // Sans effet hors de l'espace membre (aperçu admin).
  useMemberHeader({ hidden: true });
  const { ui, lang } = useFormationLocale();
  const blocker = blockingPillarMeta(pillar.number, completed, lang);
  const resumeSlug = resumeLessonSlug({ completed, lastLesson: null });
  return (
    <div className="eden-public min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b border-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center">
          <Link href={FORMATION_BASE_PATH} className="flex items-center gap-2 text-[14px] font-semibold text-foreground hover:text-primary">
            <ArrowLeft className="w-4 h-4" /> {ui.backToCourse}
          </Link>
        </div>
      </header>
      <main className="flex-1 flex items-center justify-center px-5 py-16">
        <div className="max-w-md text-center">
          <span className="w-14 h-14 mx-auto rounded-2xl bg-card border border-border text-[#56615A] flex items-center justify-center"><Lock className="w-6 h-6" /></span>
          <p className="mt-5 text-[12px] font-bold uppercase tracking-[0.18em] text-primary">{ui.pillarEyebrow(pillar.number, pillar.title)}</p>
          <h1 className="mt-2 font-headline text-[28px] font-bold leading-tight text-foreground">{ui.pillarLockedTitle(pillar.number)}</h1>
          {blocker && <p className="mt-3 text-[15.5px] leading-relaxed text-[#3F4A43]">{ui.pillarLockedDesc(requiredPillarsLight(pillar.number))}</p>}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {blocker && resumeSlug && (
              <Link href={`${FORMATION_BASE_PATH}/${resumeSlug}`} className="inline-flex items-center gap-2 h-11 px-5 rounded-full bg-primary text-white text-[14px] font-bold hover:bg-primary/90">
                {ui.resumePillar(blocker.number)} <ArrowRight className="w-4 h-4" />
              </Link>
            )}
            <Link href={FORMATION_BASE_PATH} className="inline-flex items-center h-11 px-5 rounded-full border border-border bg-card text-[14px] font-bold text-foreground hover:border-primary/40">
              {ui.backToCourse}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

function LessonLink({ lesson, direction, basePath, onNavigate }: { lesson: Lesson; direction: "previous" | "next"; basePath: string; onNavigate?: () => void }) {
  const { ui } = useFormationLocale();
  const next = direction === "next";
  return (
    <Link href={`${basePath}/${lesson.slug}`} onClick={onNavigate}
      className={cn("group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 hover:border-primary/40 transition-colors", next && "flex-row-reverse text-right")}>
      <span className="relative w-20 h-14 rounded-xl overflow-hidden shrink-0 bg-muted">
        <Image src={lesson.image.card} alt="" fill sizes="80px" className="object-cover" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-semibold text-[#56615A]">{next ? ui.nextLesson : ui.previousLesson} · {lesson.number}</span>
        <span className="block text-[15px] font-semibold text-foreground leading-snug group-hover:text-primary line-clamp-2">{lesson.title}</span>
      </span>
      {next ? <ArrowRight className="w-5 h-5 text-primary shrink-0" /> : <ArrowLeft className="w-5 h-5 text-primary shrink-0" />}
    </Link>
  );
}
