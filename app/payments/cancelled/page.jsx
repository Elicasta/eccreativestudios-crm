export default function PaymentCancelledPage() {
  return (
    <main
      className="min-h-screen grid place-items-center px-6 text-center"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <div className="max-w-lg">
        <p className="text-xs uppercase tracking-[0.24em] opacity-60">
          Payment not completed
        </p>
        <h1 className="mt-4 text-4xl font-semibold">No charge was made.</h1>
        <p className="mt-4 leading-7 opacity-70">
          You can safely return to the invoice and try again when you’re ready.
        </p>
      </div>
    </main>
  );
}
