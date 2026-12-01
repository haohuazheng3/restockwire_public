/**
 * The confirmation email after "Delete this account" on the dashboard (lib/account/delete.ts): proof for the member
 * that it is done, and the notice the owner of the address gets if someone else did it. In the member's language,
 * from alerts@, replies to contact@. It is the last mail the address gets from us.
 *
 * The strings live here and not in lib/i18n/notify: that folder is part of the poller's code fingerprint
 * (poller/deps.json), and a site-only email should not restart the poller hosts. Written for this site (docs/voice.md).
 */
import { env } from "@/lib/env";
import type { Lang } from "@/lib/i18n/locales";
import { sendPlainEmail } from "./resend";
import { SUPPORT_REPLY_TO } from "./cancelled";

interface Text { subject: string; done: string; plan: (plan: string) => string; kept: string; notYou: string }

const en: Text = {
  subject: "RestockWire: account deleted",
  done: "Your RestockWire account is deleted. Its alerts, devices and alert log went with it, and none of it can be restored.",
  plan: (p) => `The ${p} plan stopped at the same moment. It will not renew, and no further charges are made.`,
  kept: "Stripe, which handles our payments, keeps the payment records tax law requires.",
  notYou: "Not your doing? Reply to this email and tell us.",
};
const de: Text = {
  subject: "RestockWire: Konto gelöscht",
  done: "Ihr RestockWire-Konto ist gelöscht. Alarme, Geräte und das Alarmprotokoll sind mit entfernt und lassen sich nicht wiederherstellen.",
  plan: (p) => `Der Tarif ${p} endete im selben Moment. Er verlängert sich nicht, und es wird nichts mehr abgebucht.`,
  kept: "Stripe, unser Zahlungsabwickler, bewahrt die steuerrechtlich vorgeschriebenen Zahlungsbelege auf.",
  notYou: "Das waren nicht Sie? Antworten Sie auf diese E-Mail und sagen Sie es uns.",
};
const fr: Text = {
  subject: "RestockWire : compte supprimé",
  done: "Votre compte RestockWire est supprimé. Ses alertes, ses appareils et son journal d’alertes sont partis avec lui et ne peuvent pas être restaurés.",
  plan: (p) => `La formule ${p} s’est arrêtée au même moment. Elle ne sera pas renouvelée et plus aucun prélèvement n’est effectué.`,
  kept: "Stripe, qui gère nos paiements, conserve les justificatifs que la loi fiscale impose.",
  notYou: "Ce n’était pas vous ? Répondez à cet e-mail pour nous le dire.",
};

const TEXT: Partial<Record<Lang, Text>> = {
  en,
  ja: {
    subject: "RestockWire：アカウントを削除しました",
    done: "RestockWireのアカウントを削除しました。通知設定、登録端末、通知の記録も同時に消去され、復元はできません。",
    plan: (p) => `${p}プランも同時に終了しました。更新はされず、以後の請求は発生しません。`,
    kept: "税法上必要な支払い記録は、決済を担当するStripeが保管します。",
    notYou: "ご自身の操作でない場合は、このメールに返信してお知らせください。",
  },
  ko: {
    subject: "RestockWire: 계정이 지워졌어요",
    done: "RestockWire 계정이 지워졌어요. 알림 설정, 등록한 기기, 알림 기록도 함께 사라졌고 복구할 수 없어요.",
    plan: (p) => `${p} 요금제도 같은 시점에 끝났어요. 갱신되지 않고 더 이상 청구되지 않아요.`,
    kept: "세법상 필요한 결제 기록은 결제를 맡은 Stripe가 보관해요.",
    notYou: "직접 하신 일이 아니라면 이 메일에 답장으로 알려 주세요.",
  },
  "zh-TW": {
    subject: "RestockWire：帳號已刪除",
    done: "你的 RestockWire 帳號已經刪除，通知設定、登記的裝置和通知紀錄也跟著清除，無法救回。",
    plan: (p) => `${p} 方案在同一時間結束：不會續訂，也不會再有任何扣款。`,
    kept: "稅法要求保存的付款紀錄，由負責收款的 Stripe 保管。",
    notYou: "不是你本人操作的嗎？請回覆這封信告訴我們。",
  },
  "zh-HK": {
    subject: "RestockWire：帳戶已刪除",
    done: "你的 RestockWire 帳戶已經刪除，提醒設定、登記的裝置及提醒紀錄亦同時清除，無法復原。",
    plan: (p) => `${p} 方案於同一時間結束：不會續訂，亦不會再有任何收費。`,
    kept: "稅務法例要求保存的付款紀錄，由負責收款的 Stripe 保管。",
    notYou: "並非你本人操作？請回覆此電郵通知我們。",
  },
  de,
  "de-CH": { ...de, plan: (p) => de.plan(p).replace(/ß/g, "ss") },
  fr,
  "fr-CA": fr,
  it: {
    subject: "RestockWire: account eliminato",
    done: "Il tuo account RestockWire è eliminato. Avvisi, dispositivi e registro degli avvisi sono spariti con lui e non si possono recuperare.",
    plan: (p) => `Il piano ${p} si è fermato nello stesso momento. Non si rinnova e non vengono fatti altri addebiti.`,
    kept: "Stripe, che gestisce i nostri pagamenti, conserva le ricevute richieste dalla legge fiscale.",
    notYou: "Non sei stato tu? Rispondi a questa email e faccelo sapere.",
  },
  es: {
    subject: "RestockWire: cuenta borrada",
    done: "Tu cuenta de RestockWire está borrada. Sus avisos, sus dispositivos y el registro de avisos se fueron con ella y no se pueden recuperar.",
    plan: (p) => `El plan ${p} se detuvo en el mismo momento. No se renueva y no se hace ningún cobro más.`,
    kept: "Stripe, que gestiona nuestros pagos, guarda los justificantes que exige la ley fiscal.",
    notYou: "¿No has sido tú? Responde a este correo y dínoslo.",
  },
  nl: {
    subject: "RestockWire: account verwijderd",
    done: "Je RestockWire-account is verwijderd. De alerts, apparaten en het alertlogboek zijn mee gewist en kunnen niet worden teruggehaald.",
    plan: (p) => `Het ${p}-abonnement is op hetzelfde moment gestopt. Het wordt niet verlengd en er wordt niets meer afgeschreven.`,
    kept: "Stripe, dat onze betalingen verwerkt, bewaart de betaalgegevens die de belastingwet voorschrijft.",
    notYou: "Heb jij dit niet gedaan? Beantwoord deze e-mail en laat het ons weten.",
  },
  sv: {
    subject: "RestockWire: kontot är raderat",
    done: "Ditt RestockWire-konto är raderat. Notiser, enheter och notisloggen försvann samtidigt och går inte att återskapa.",
    plan: (p) => `${p} upphörde i samma stund. Den förnyas inte och inga fler dragningar görs.`,
    kept: "Stripe, som sköter våra betalningar, sparar de betalningsunderlag som skattelagen kräver.",
    notYou: "Var det inte du? Svara på det här mejlet och berätta.",
  },
  ar: {
    subject: "RestockWire: تم حذف الحساب",
    done: "حُذف حسابك في RestockWire. ذهبت معه تنبيهاته وأجهزته وسجلّ التنبيهات، ولا يمكن استعادة شيء منها.",
    plan: (p) => `توقفت باقة ${p} في اللحظة نفسها. لن تتجدد ولا تُخصم أي مبالغ أخرى.`,
    kept: "تحتفظ Stripe، التي تتولى مدفوعاتنا، بسجلات الدفع التي يفرضها قانون الضرائب.",
    notYou: "لم تكن أنت؟ ردّ على هذه الرسالة وأخبرنا.",
  },
};

/** Subject and plain text. `planName`: the plan the deletion ended (null: none was running). */
export function deletedEmail(lang: Lang, planName: string | null): { subject: string; text: string } {
  const T = TEXT[lang] ?? en;
  const plan = planName ? [T.plan(planName), ""] : [];
  return { subject: T.subject, text: [T.done, "", ...plan, T.kept, "", T.notYou, "", "— RestockWire", env.siteUrl()].join("\n") };
}

/** Sends it; returns the provider id. Throws on failure (the caller records it; the deletion stands). */
export async function sendDeletedConfirmation(email: string, lang: Lang, planName: string | null): Promise<string> {
  const { subject, text } = deletedEmail(lang, planName);
  return sendPlainEmail(email, subject, text, SUPPORT_REPLY_TO);
}
