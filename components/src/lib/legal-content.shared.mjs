import content from "../data/legal-content.json" with { type: "json" };
import { bookingCancellationNotice, bookingPolicy } from "./booking-policy.shared.mjs";

const policyCopy = {
  cancellationNotice: bookingCancellationNotice,
  paymentNotice: bookingPolicy.paymentNotice,
  openGamePaymentNotice: bookingPolicy.openGamePaymentNotice,
  refundNotice: bookingPolicy.refundNotice,
};

export const policyVersion = content.version;
export const legalLastUpdated = content.lastUpdated;
export const legalEffectiveDate = content.effectiveDate;

function resolveParagraph(paragraph) {
  return paragraph.replace(/\{\{(\w+)\}\}/g, (_match, key) => {
    if (!Object.hasOwn(policyCopy, key)) throw new Error(`Unknown booking policy reference: ${key}`);
    return policyCopy[key];
  });
}

export const legalPages = Object.fromEntries(Object.entries(content.pages).map(([path, page]) => [path, {
  ...page,
  sections: page.sections.map(section => ({ ...section, body: section.body.map(resolveParagraph) })),
}]));

export function legalDate(value) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

export function legalPageLinks(path) {
  const page = legalPages[path];
  return [
    ...page.links.map(href => [legalPages[href].title, href]),
    ...(page.externalLinks ?? []),
  ];
}
