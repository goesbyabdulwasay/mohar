import { MoharApiError, type Transaction } from "@mohar/sdk";
import Link from "next/link";
import { connection } from "next/server";
import { Gold3D } from "@/components/Gold3D";
import {
  ActivityRow,
  HomeHeader,
  Icon,
  Panel,
  RoundIcon,
  SectionTitle,
  TabBar,
  type IconName,
} from "@/components/kit";
import { errorMessage, grams, gramsFigure, initials, pkrWhole, tola, when } from "@/lib/format";
import { getMohar } from "@/lib/mohar";
import { partner } from "@/lib/partner";
import { customerForWallet, requireCustomer, withWallet } from "@/lib/session";

export default async function Home() {
  await connection();
  const customer = await requireCustomer();
  const p = partner();
  const header = (
    <HomeHeader word={p.word} initials={initials(customer.name)} name={customer.name} />
  );

  let data;
  try {
    data = await withWallet(customer, async (walletId) => {
      const [balance, activity] = await Promise.all([
        getMohar().getBalance(walletId),
        getMohar().listTransactions({ walletId, limit: 5 }),
      ]);
      return { walletId, balance, activity: activity.data };
    });
  } catch (error) {
    // MOHAR answered with an error (a refused key, a conflict…), or did not answer at all.
    const answered = error instanceof MoharApiError;
    return (
      <>
        {header}
        <section className="flex flex-col gap-3 px-5 pt-6">
          <RoundIcon name="pause" tone="bg-apricot text-ink" size={48} />
          <h1 className="font-display text-2xl font-extrabold tracking-[-0.03em]">
            Gold Savings is unavailable
          </h1>
          {answered ? (
            <p className="text-ink-soft">
              The gold provider refused the request: {errorMessage(error)} (
              <code className="font-mono text-sm">{error.code}</code>). The details are under Behind
              the scenes.
            </p>
          ) : (
            <p className="text-ink-soft">
              The {p.kind} can&apos;t reach its gold provider right now. Start the MOHAR API (
              <code className="font-mono text-sm">pnpm --filter @mohar/api dev</code>) and refresh.
            </p>
          )}
        </section>
        <TabBar word={p.word} />
      </>
    );
  }

  const { balance, activity, walletId } = data;
  const actions: [string, IconName, string, string][] = [
    ["Buy", "buy", "/buy", "bg-primary text-on-primary hover:brightness-110"],
    ["Sell", "sell", "/sell", "text-ink shadow-[inset_0_0_0_2px_var(--color-ink)] hover:bg-card"],
    ["Send", "send", "/send", "text-ink shadow-[inset_0_0_0_2px_var(--color-ink)] hover:bg-card"],
  ];

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 px-5 pt-1 pb-6">
        <section aria-label="Gold savings" className="settle-in">
          <Gold3D
            scene="coin"
            label="A gold mohur coin, turning slowly"
            className="block h-[150px] w-full"
          />
          <p className="mt-1 text-sm font-medium text-label">Your gold</p>
          <p
            className="mt-1 font-display text-[52px] leading-[1.02] font-extrabold tracking-[-0.045em]"
            title={`${balance.grams} g`}
          >
            {gramsFigure(balance.grams)}
            <span className="ml-1 text-[28px] font-bold">g</span>
          </p>
          <p className="mt-1 text-xl font-bold tracking-[-0.02em] text-gold">
            ≈ {pkrWhole(balance.valuePkr)}
          </p>
          <p className="mt-1 text-[13px] text-label">
            ≈ {tola(balance.grams)} tola · {pkrWhole(balance.price.pricePerGramPkr)} per gram
          </p>
        </section>

        <nav aria-label="Gold actions" className="grid grid-cols-3 gap-2.5">
          {actions.map(([label, icon, href, style]) => (
            <Link
              key={href}
              href={href}
              className={`flex h-14 items-center justify-center gap-1.5 rounded-full text-[15px] font-bold transition ${style}`}
            >
              <Icon name={icon} size={18} />
              {label}
            </Link>
          ))}
        </nav>

        <Link
          href="/verify"
          className="flex items-center gap-3 rounded-[22px] bg-ink px-5 py-4 text-cream hover:bg-[#3a2c22]"
        >
          <span className="flex-1">
            <span className="block font-bold">Every gram backed</span>
            <span className="text-[13px] text-night-soft">
              In your name, checked after every trade
            </span>
          </span>
          <span className="text-sm font-bold text-[#ff8a45]">See proof</span>
        </Link>

        <Panel className="px-[18px] pt-4 pb-1.5">
          <SectionTitle>Recent activity</SectionTitle>
          {activity.length === 0 ? (
            <p className="py-3 text-sm text-ink-soft">
              No gold yet. Start with as little as Rs {p.fromPkr.toLocaleString("en-PK")}: buy a
              fraction of a gram, not a whole tola.
            </p>
          ) : (
            <div className="mt-1">
              {activity.map((txn, i) => (
                <Activity key={txn.id} txn={txn} walletId={walletId} first={i === 0} />
              ))}
            </div>
          )}
        </Panel>
      </div>
      <TabBar word={p.word} />
    </>
  );
}

function Activity({
  txn,
  walletId,
  first,
}: {
  txn: Transaction;
  walletId: string;
  first: boolean;
}) {
  const incoming = txn.type === "mint" || (txn.type === "transfer" && txn.walletId !== walletId);
  const failed = txn.status === "failed";
  const pending = txn.status === "pending" || txn.status === "submitted";
  let name = txn.type === "mint" ? "Bought gold" : txn.type === "burn" ? "Sold gold" : "";
  let icon: IconName = txn.type === "mint" ? "buy" : txn.type === "burn" ? "sell" : "send";
  let tone = txn.type === "mint" ? "bg-sand" : txn.type === "burn" ? "bg-stone" : "bg-sky";
  if (txn.type === "transfer") {
    const other = customerForWallet(incoming ? txn.walletId : txn.counterpartyWalletId);
    name = incoming
      ? `Received from ${other?.firstName ?? "a customer"}`
      : `Sent gold to ${other?.firstName ?? "a customer"}`;
    if (incoming) {
      icon = "receive";
      tone = "bg-apricot";
    }
  }
  if (failed) {
    icon = "refresh";
    tone = "bg-apricot";
  }
  return (
    <ActivityRow
      first={first}
      href={`/tx/${txn.id}`}
      icon={icon}
      iconTone={tone}
      name={name}
      sub={`${when(txn.createdAt)}${failed ? ", cancelled" : pending ? ", settling" : ""}`}
      amount={`${incoming ? "+" : "−"}${grams(txn.grams)}`}
      tone={incoming && !failed ? "text-ok" : "text-ink"}
      strike={failed}
    />
  );
}
