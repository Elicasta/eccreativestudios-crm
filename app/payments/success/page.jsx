import { CheckCircle2 } from "lucide-react";

export default function PaymentSuccessPage() {
  return (
    <main
      className="min-h-screen grid place-items-center px-6 text-center"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <div className="max-w-lg">
        <CheckCircle2
          className="mx-auto h-12 w-12"
          style={{ color: "#55765D" }}
        />
        <h1 className="mt-6 text-4xl font-semibold">Payment received</h1>
        <p className="mt-4 leading-7 opacity-70">
          Thank you. Stripe is confirming the payment with the studio; your
          invoice will update from the verified webhook.
        </p>
      </div>
    </main>
  );
}
