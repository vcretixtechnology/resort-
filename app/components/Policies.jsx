import { brand, cancelling } from "../data";
import { ContactDetails } from "./Visit";

/* Only what this website really does and what the owner has said. Amounts and times stand where they are kept up to date:
   on the villa's page and in the booking. Change `updated` together with the words. */
const updated = "31 December 2026";
const link = (href, words) => <a href={href}>{words}</a>;
const pages = {
  terms: {
    title: "Terms",
    parts: [
      [
        "Who we are",
        `${brand} offers seven villas in ECR, Kovalam and Nemmeli. The villas are managed by Mohamed Wasim. When you book, you accept these terms.`,
      ],
      [
        "Your booking",
        "You need an account to book, so that you can find your booking again. Please give your real name and a phone number where we can reach you.",
        "You see the full price for your dates before you book. The price in your booking does not change later, unless you ask for other dates or guests.",
        "If you pay online, your booking is confirmed when the payment has arrived. A room is kept for a short time while you pay. If you send a booking request instead, your stay is confirmed when we have answered you.",
      ],
      [
        "Payment",
        "You can pay the advance or the full amount. The advance is shown before you pay. You can pay the rest online under Track Your Booking, or directly to the owner.",
        "Online payments go through Razorpay.",
      ],
      [
        "Your stay",
        "The times for check-in and check-out, the hours of a couple room and the number of guests are shown on the page of each villa and in your booking. More guests cost extra: please ask us first.",
        "If a villa has house rules, you see them before you book. Please follow them.",
      ],
      [
        "Cancellation",
        <>
          {cancelling} See {link("/cancellation", "Cancellation")}.
        </>,
      ],
      [
        "Your data",
        <>
          How we use your data is described in {link("/privacy", "Privacy")}.
        </>,
      ],
      [
        "Changes",
        "We can change these terms. For your booking, the terms from the day you booked stay valid. The law of India applies.",
      ],
    ],
  },
  privacy: {
    title: "Privacy",
    parts: [
      [
        "What we collect",
        "Your account: name, email and password. The password is stored in a protected form, so nobody here can read it.",
        "Your booking: name, phone, email, villa, dates, number of guests, special requests, and a review if you write one.",
        "Your query: name, phone, villa, date and message.",
      ],
      [
        "What we use it for",
        "We use it for your booking and your stay, to answer you, to contact you by phone, WhatsApp or email about it, and for our accounts. We do not sell your data and we do not use it for advertising.",
      ],
      [
        "Payments",
        "You enter your card, UPI or bank details with Razorpay, not with us. We only receive the amount, the status and the number of the payment.",
      ],
      [
        "Who else handles it",
        "Companies that work for us: Supabase for the database and the sign-in, with the data stored in Ireland, Razorpay for payments, WhatsApp when you write to us there and for messages to the owner about bookings, and the services that run this website and send its emails. We also give out data when the law asks us to.",
      ],
      [
        "In your browser",
        "Your browser remembers that you are signed in, until you sign out. Your chat with our automatic helper stays in your browser until you close the page. There are no advertising cookies on this website.",
      ],
      [
        "How long we keep it",
        "We keep bookings and payments as long as our accounts and the law need them. Other data is deleted when you ask us to.",
      ],
      [
        "Your rights",
        "You can ask us what we have stored about you, and have it corrected or deleted. Call us or write to us on WhatsApp.",
      ],
    ],
  },
  cancellation: {
    title: "Cancellation",
    parts: [
      [
        "How to cancel",
        "To cancel a booking, please contact the owner by phone or WhatsApp. Have your booking number ready. You find it under Track Your Booking.",
      ],
      [
        "Refunds",
        "Cancelled bookings are not refunded. That is also true for the advance.",
        "If you paid too much, or your payment arrived after your reservation had ended, you get that money back.",
      ],
      [
        "Other dates",
        "Would you rather come on another day? Open your booking under Track Your Booking and press Ask for a change, or talk to the owner.",
      ],
    ],
  },
};
export default function Policy({ name, contact }) {
  const { title, parts } = pages[name];
  return (
    <section className="policy">
      <h1>{title}</h1>
      {parts.map(([head, ...words]) => (
        <div key={head}>
          <h2>{head}</h2>
          {words.map((x, i) => (
            <p key={i}>{x}</p>
          ))}
        </div>
      ))}
      <div>
        <h2>Contact the owner</h2>
        <ContactDetails saved={contact} />
      </div>
      <small>Last updated: {updated}</small>
    </section>
  );
}
