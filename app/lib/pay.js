import { api } from "./api";

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
let loading;
function razorpay() {
  if (window.Razorpay) return Promise.resolve();
  loading ||= new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = done;
    script.onerror = () => {
      loading = undefined;
      script.remove();
      fail(
        new Error(
          "The payment window could not be opened. Check your connection and try again.",
        ),
      );
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Opens Razorpay for a booking. Resolves to "closed" when the guest closes the window, or to the
 * booking's status once the backend has checked the payment.
 *
 * Razorpay's window sits in the normal page, so any open <dialog> would cover it:
 * `beforeOpen` closes it and `afterClose` brings it back.
 */
export async function pay(
  booking,
  { advanceOnly = false, beforeOpen, afterClose },
) {
  const [order] = await Promise.all([
    api("/api/bookings/" + booking.id + "/checkout", {
      method: "POST",
      body: { advanceOnly },
    }),
    razorpay(),
  ]);
  beforeOpen?.();
  const answer = await new Promise((done) => {
    const checkout = new window.Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "ECR Beach Stays",
      description: booking.propertyName + " · " + order.reference,
      prefill: {
        name: booking.guestName,
        email: booking.guestEmail || undefined,
        contact: booking.guestPhone || undefined,
      },
      theme: { color: "#e32348" },
      handler: done,
      modal: { ondismiss: () => done(null) },
    });
    checkout.open();
  });
  afterClose?.();
  if (!answer) return "closed";
  try {
    const { status } = await api(
      "/api/bookings/" + booking.id + "/checkout/verify",
      {
        method: "POST",
        body: {
          orderId: answer.razorpay_order_id,
          paymentId: answer.razorpay_payment_id,
          signature: answer.razorpay_signature,
        },
      },
    );
    return status;
  } catch (error) {
    if (error.code === "PAYMENT_NOT_VERIFIED") throw error;
    // The money may have arrived although our answer was lost. Razorpay also tells the backend directly.
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      const latest = await api("/api/bookings/" + booking.id).catch(() => null);
      if (latest && latest.paid > booking.paid) return latest.status;
      if (latest && latest.status !== booking.status) return latest.status;
    }
    throw new Error(
      "Your payment is still being checked. You will find the result under Track Your Booking, and we will email you. Please do not pay again.",
    );
  }
}
