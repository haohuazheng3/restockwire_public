/**
 * English client strings: the alert setup (AlertSetup, AlertEditor, PhoneMatrix, StorePicker, EmailSignIn,
 * PlanPanel, PlanButton). Plain data: "{name}" placeholders (format.fill, or Rich when a value is an element),
 * plural forms { one, other } with "#" for the number (format.plural). These values reproduce the site's
 * English text exactly, spaces and punctuation included (a leading space marks text that follows another
 * piece on the same line). Model names, storage sizes, plan names and "$5" amounts are filled in, never
 * translated; plans are billed in US dollars in every language.
 */
import type { CountryCode } from "@/lib/apple/countries";
import type { Forms } from "@/lib/i18n/format";

export const alerts = {
  /** The home page's block (AlertSetup). */
  setup: {
    title: "Set up alerts",
    lead: "One alert covers one configuration at one store.",
  },
  /** The lightbox's steps (phones → stores → turn on): the progress line and the buttons. */
  steps: { of: "Step {n} of {total}", next: "Next", back: "Back", finish: "Turn on" },

  /** The editor: phones × stores, the sum line, turning alerts on (AlertEditor). */
  editor: {
    /** Joins the two or three names a folded section lists. */
    listSep: ", ",
    phonesTitle: "Products",
    storesTitle: "Stores",
    phonesNone: "Choose storage and color",
    storesNone: "Choose pickup locations",
    phones: { one: "# product", other: "# products" } as Forms,
    stores: { one: "# store", other: "# stores" } as Forms,
    alerts: { one: "# alert", other: "# alerts" } as Forms,
    /** "1 phone × 3 stores = 3 alerts" ({phones}, {stores}, {alerts}: the three forms above). */
    sum: "{phones} × {stores} = {alerts}",
    pickBoth: "Choose a product and a store.",
    /** {price}: "$5". */
    fits: "{plan} · {limit} alerts · {price}/mo",
    overAny: "Maximum of {most} alerts.",
    tickStore: "Choose a pickup store.",
    tickPhone: "Choose a product.",
    tickEach: "Choose a product and a store.",
    offUntilPlan: "Paused until you choose a plan.",
    onWith: "{plan} · {on} of {limit} active",
    /** After onWith: " · {n} off". */
    off: " · {n} off",
    overPlan: "{n} exceeds {plan}’s {limit} alerts. Remove a pick or upgrade.",
    overMost: "{n} exceeds the {most}-alert limit. Remove a pick.",
    overPlanHave: "{have} saved. {plan} covers {limit}. Remove picks or upgrade.",
    upgradeTo: "Upgrade to {plan} · {limit} alerts · ${price}/mo",
    saving: "Saving",
    saved: "✓ Saved",
    notSaved: "Not saved",
    saveFailed: "Your alerts were not saved",
    saveFailedStatus: "Save failed ({status})",
    checkoutUnavailable: "Checkout is down for now",
    seePlans: "Compare plans",
    signIn: "Sign in",
    signInLead: "Sign in or join with a 6-digit email code.",
    turnOn: { one: "Sign in to save this alert", other: "Sign in to save # alerts" } as Forms,
    thenPlan: "Choose a plan next. {plan} · {price}/mo · Cancel anytime.",
    untickFew: "Select up to {most} alerts to continue.",
    continueWith: { one: "Next, with # alert", other: "Next, with # alerts" } as Forms,
    /** Before choosePlan, just after signing in. */
    savedN: { one: "# alert saved. ", other: "# alerts saved. " } as Forms,
    choosePlan: { one: "Choose a plan to start", other: "Choose a plan to start" } as Forms,
    /** After "$5" in bold. */
    perMo: "/mo",
    fitsYour: " · covers your {n}",
    /** {fast}, {all}, {push}: "5 s", "15 s", "3 s" (format.unit). The only intervals the site states: 15 s and 5 s. */
    speedLine: "Checks every {fast} at your stores, {all} elsewhere. Push sent ~{push} after confirmation.",
    /** After speedLine. */
    afterSpeed: " Monthly via Stripe. Card or Link. Cancel anytime.",
    alertsOn: "✓ Alerts running. ",
    /** {device}: the phone's name ("iPhone"), else `phone`. */
    goesTo: "They arrive on your {device}.",
    phone: "phone",
    /** {link}: getOnPhoneLink as a link. */
    getOnPhone: "{link}.",
    getOnPhoneLink: "Set them up on your phone",
    myAlerts: "My alerts",
  },

  /** "Which change catches the most listings?" under the editor's sum line (PickupWindows): a count of the past, no odds. */
  windows: {
    title: "Compare past listings",
    /** The folded line. {windows}: windowsN; {days}: daysN. */
    had: "{windows} in the past {days}",
    windowsN: { one: "# listing", other: "# listings" } as Forms,
    daysN: { one: "# day", other: "# days" } as Forms,
    /** After `had`: the change that adds most. {gain}: gainN; {what}: a colour, storage or store. */
    best: " · {what} {gain}",
    /** After `had`: no candidate adds a listing. */
    noGain: " · no gain from a single change",
    gainN: { one: "+# listing", other: "+# listings" } as Forms,
    /** The comparison is too small. {days}: daysN; {n}: listings counted in all. */
    tooFew: "Too few listings to compare ({n} in {days})",
    counting: "Reading the log…",
    /** {time}: "46 min" (the selection's listings added up). */
    listed: "Listed for {time} total. Overlaps count once.",
    /** A store to add: {store}, {dist} ("3 mi" or "5 km", by road, estimated). */
    storeAt: "{store}, ~{dist}",
    /** The alerts a change adds. */
    cost: { one: "# more alert", other: "# more alerts" } as Forms,
    addButton: "Add",
    /** The button's label for screen readers; {what}: a colour, storage or store. */
    add: "Add {what}",
    note: "Apple pickup listings until sell-out or now. Past listings can’t predict future stock.",
  },

  /** The phone grid (PhoneMatrix). */
  matrix: {
    model: "Model",
    configs: "{model}: configurations",
  },

  /** The store list (StorePicker). Place names come from i18n/places. */
  picker: {
    country: "Country",
    find: "Search stores",
    searchUs: "ZIP, city, state or store",
    search: "City or store",
    /** {noun}: regionNoun of the country. */
    searchRegion: "City, {noun} or store",
    locating: "Locating",
    nearMe: "Near me",
    nearestYou: "Nearest stores",
    locatedNow: "Location refreshed. Closest stores on top.",
    locBlocked: "Allow location in settings or search by place.",
    /** The reader is in another country with tracked stores. {country}: its name; {inCountry}: "in Canada", "in the UK" (English). */
    elsewhere: "Located {inCountry}? Switch to its stores",
    zipNotFound: "Unknown ZIP, showing the closest to that area",
    /** {place}: a ZIP, a store ("Apple Fifth Avenue"), a city or a region. */
    nearestTo: "Closest to {place}",
    regionFirst: "{place} A–Z, then the closest outside it",
    placeFirst: "{place} on top, then the closest outside it",
    finding: "Looking up stores near you…",
    noLocationUs: "Location unavailable: enter a ZIP or city, or choose a state",
    noLocation: "Location unavailable: enter a city or store",
    noLocationRegion: "Location unavailable: enter a city or store, or choose a {noun}",
    promptUs: "Enter a ZIP or city, or tap Near me",
    prompt: "Enter a city or store, or tap Near me",
    /** {unit}: `miles` or `km` (English pages say miles, all other languages km). {from}: `you` or a ZIP. */
    byRoad: "estimated {unit} by road from {from}",
    miles: "miles",
    km: "km",
    you: "you",
    zip: "ZIP {zip}",
    zipForDistances: "enter your ZIP to see distances",
    nearMeForDistances: "tap Near me to see distances",
    alreadyOn: "{n} running already",
    preticked: "closest {n} pre-ticked",
    pickRegion: "Choose a {noun}",
    /** Name of the level between country and city in a store list (state, prefecture, canton…). */
    regionNoun: {
      us: "state", ca: "province", au: "state", uk: "area", de: "state", fr: "department", it: "province", es: "province", jp: "prefecture",
      sg: "area", hk: "area", ae: "emirate", ch: "canton", nl: "province", se: "county", at: "state", be: "region", kr: "province", tw: "city",
    } satisfies Record<CountryCode, string>,
    storesLabel: "Stores",
    on: "running",
    turningOff: "switching off",
    byRoadTitle: "Estimated road distance",
    /** The drive time of a store you are at. */
    here: "here",
    directions: "Directions",
    /** {store}: "Apple Fifth Avenue". */
    directionsTo: "Get directions to {store}",
    showMore: "{n} more",
    noMatchUs: "Nothing found. Search by ZIP, city or state.",
    noMatch: "Nothing found. Search by city or store.",
    noMatchRegion: "Nothing found. Search by city, {noun} or store.",
    alsoChosen: "Already picked",
  },

  /** Email + code (EmailSignIn). */
  signIn: {
    loadFailed: "Sign-in didn’t load. Check your connection and try again.",
    sendCode: "Send code",
    sending: "Sending",
    verify: "Confirm",
    verifying: "Confirming",
    placeholder: "you@example.com",
    emailLabel: "Email",
    codeLabel: "6-digit code",
    invalidEmail: "That email address is not valid",
    enterCode: "Type the 6-digit code",
    incomplete: "Sign-in not finished ({status}); please retry",
    failed: "That did not work",
    /** {email}: the address, as an element. */
    codeSent: "Code sent to {email}",
    resend: "send again",
    changeEmail: "use another email",
    /** Shown under the code field from the second code on: the earlier one is cancelled. */
    newestCode: "Use the newest code. It may take a minute.",
    /** {terms}, {privacy}: termsLink and privacyLink as links. */
    terms: "By continuing, you accept our {terms} and {privacy}.",
    termsLink: "Terms",
    privacyLink: "Privacy Policy",
    /**
     * Clerk error codes mapped to local wording. English pages skip this and print Clerk's message unchanged.
     * A code missing here shows Clerk's message.
     */
    clerk: {
      action_blocked: "Couldn’t send the code from this browser. Wait a few seconds and retry, or open this page in another browser.",
      form_code_incorrect: "Wrong code. Check the email and retry.",
      verification_expired: "This code is no longer valid. Tap send again for a fresh one.",
      verification_failed: "Too many incorrect codes. Tap send again for a fresh one.",
      form_param_format_invalid: "That email address is not valid",
      form_identifier_exists: "An account with this email already exists. Retry to sign in.",
      too_many_requests: "Too many attempts. Wait a minute and retry.",
      rate_limit_exceeded: "Too many attempts. Wait a minute and retry.",
      user_locked: "This account is temporarily locked. Retry later.",
    } as Record<string, string>,
  },

  /** The plan, changing and cancelling it (PlanPanel, ChangeConfirm, CancelConfirm). {price} and {amount}: "$5", "$4.17". */
  plan: {
    nextRenewal: "the next renewal",
    unavailable: "Not available at the moment",
    priceFailed: "No price for this change yet",
    bankConfirm: "Your bank has to approve the payment.",
    notChanged: "Your plan is unchanged. Retry in a minute.",
    changeTo: "Move to {plan}",
    upgradeTo: "Move up to {plan}",
    switchTo: "Move down to {plan}",
    today: "Today",
    /** An estimate (before Stripe has the exact figure). */
    about: "about {amount}",
    aboutCap: "About {amount}",
    daysLeft: { other: "covering the # days remaining in this period" } as Forms,
    discount: "· covered by your discount",
    /** A downgrade: what stays until the renewal it starts at ({plan}: the plan paid for). */
    stays: "{plan} runs until {date}",
    noRefund: "The rest of this month is not refunded or credited.",
    confirmSwitchOn: "Move down on {date}",
    pending: "From **{date}** you're on {plan}: {price}/month, {limit} alerts. {current} runs as it is until then.",
    keep: "Stay on {plan}",
    fromBadge: "Starts {date}",
    scheduled: "{plan} runs until {date}; {next} with {limit} alerts takes over then.",
    then: "Then",
    perMonth: "{price}/month",
    from: "from {date}",
    alerts: "Alerts",
    youHave: "· {n} saved",
    newestOff: "; your {n} newest pause",
    paidWith: "Paid with",
    exactNote: "Stripe bills the exact amount for the remaining time, which can differ by a few cents.",
    confirmPay: "Pay {amount} now",
    confirmUpgrade: "Confirm the upgrade",
    confirmSwitch: "Confirm the change",
    cancel: "Cancel",
    finishOnStripe: "Complete it on Stripe",
    close: "Close",
    cancelSub: "End subscription",
    cancelQ: "End your {plan} plan?",
    until: "Until {date}",
    /** {alerts}: "3 alerts" in bold (editor.alerts). */
    keepsWorking: "{plan} carries on: {alerts} running, unchanged.",
    after: "After",
    /** {notCharged}: notCharged in bold. */
    alertsStop: "Alerts pause and {notCharged}.",
    notCharged: "no further charges are made",
    yourAlerts: "Your alerts",
    staySaved: "Remain saved. They start again whenever you pick a plan.",
    keepPlan: "Keep the plan",
    notCancelled: "Cancellation did not go through. Retry in a minute.",
    notResumed: "The subscription is still cancelled. Retry in a minute.",
    continues: "{plan} stays active. Next charge {date}, {price}/month.",
    paymentFailed: "payment declined",
    onOf: "{on} of {limit} alerts running",
    overOff: " · {n} above the limit, paused",
    ends: " · stops {date}",
    renews: " · next charge {date}",
    /** {date}: the end date, in bold. */
    cancelled: "Cancelled. {plan} stops on {date}; alerts pause then and no further charges are made.",
    resume: "Restart subscription",
    /** Under "Turn off" on the dashboard (a paying member, plan not cancelled): turning notifications off is not ending the plan (2026-11-22). */
    turnOffNote: "Notifications are off on this device, but {plan} still renews on {date}. Turning notifications off does not end the subscription.",
    /** Contact page, a paying member: the way out without writing in (before the cancelSub button). */
    contactCancel: "No need to write in: you can end {plan} yourself. Renewal stops at once, alerts keep running until {date}, and an email confirms it.",
    /** An account that never paid (dashboard Plan row, contact page): members signed in with another address wrote in. */
    otherEmail: "Signed in as {email}: this account has no plan. Paid with another address? Switch accounts to manage it.",
    savedOff: { one: "# alert saved, paused until a plan is active.", other: "# alerts saved, paused until a plan is active." } as Forms,
    startNow: "Alerts begin as soon as a plan is active.",
    /** After savedOff / startNow. */
    monthly: " Billed monthly, cancel anytime.",
    /** After the plan's name. */
    row: " · {price}/month for {limit} alerts",
    fitsYour: "covers your {n}",
    yourPlan: "Your plan",
    upgrade: "Move up",
    switch: "Move down",
    choose: "Choose {plan}",
    nowOn: "Current plan: {plan}, {limit} alerts.",
    cancelledUntil: "Cancelled. {plan} runs until {date}, with no further charges.",
    billing: "Billing and invoices",
    paidNote: "Upgrades bill the remaining days. Downgrades start at renewal.",
    checkoutNote: "Pay through Stripe by card or Link.",
  },

  /** The pricing page's plan buttons (PlanButton). */
  button: {
    onPlan: "✓ Current plan: {plan} · manage",
    yourPlan: "Current plan · manage",
  },
};
