import { MoharApiError, type Reserve, type ReserveProof } from "@mohar/sdk";
import { connection } from "next/server";
import { Gold3D } from "@/components/Gold3D";
import { BackHeader, Icon } from "@/components/kit";
import { grams, shortHash, when } from "@/lib/format";
import { getMohar } from "@/lib/mohar";
import { requireCustomer, withWallet } from "@/lib/session";

async function orNull<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof MoharApiError && error.code === "not_found") return null;
    throw error;
  }
}

export default async function Verify() {
  await connection();
  const customer = await requireCustomer();
  const [reserve, proof] = await Promise.all([
    orNull<Reserve>(getMohar().getReserve()),
    withWallet(customer, (walletId) => orNull<ReserveProof>(getMohar().getReserveProof(walletId))),
  ]);
  const vault = reserve ? Number(reserve.totalGramsInVault) : 0;
  const owned = reserve ? Number(reserve.tokenSupplyGrams) : 0;
  const backing = owned > 0 ? (vault / owned) * 100 : 100;

  const balanced = !reserve || reserve.fullyBacked;
  const row = "flex justify-between gap-4 py-3 text-[14.5px]";

  return (
    <div className="flex flex-1 flex-col bg-night text-cream">
      <BackHeader title="Proof" backHref="/" dark />
      <div className="flex flex-col gap-4 px-5 pt-2 pb-7">
        <section aria-label="Backing">
          <h2 className="font-display text-[40px] leading-[1.02] font-extrabold tracking-[-0.045em]">
            Every gram.
            <span className="block text-night-gold">
              {/* Never "Backed." before the vault has signed anything to back it with. */}
              {!reserve ? "Checked soon." : balanced ? "Backed." : "Being reconciled."}
            </span>
          </h2>
          <Gold3D
            scene="scale"
            balanced={balanced}
            label={
              balanced
                ? "A gold balance scale settling level: the vault holds what savers own"
                : "A gold balance scale tipped toward the ledger: the vault holds less than savers own"
            }
            className="mt-1 block h-[220px] w-full"
          />
          {reserve ? (
            <p className="text-center">
              <span
                className={`font-display text-[44px] font-extrabold tracking-[-0.04em] ${reserve.fullyBacked ? "text-cream" : "text-[#ff8a45]"}`}
              >
                {backing.toFixed(2)}%
              </span>
              <span className="block text-[13px] text-night-soft">backed</span>
            </p>
          ) : null}
        </section>

        <section aria-label="Your gold" className="rounded-[22px] bg-night-raised px-[18px] py-4">
          <p className="font-bold">
            {proof
              ? proof.verifiedOnChain
                ? `Your ${grams(proof.grams)} is accounted for`
                : "Not yet verified"
              : "Nothing to verify yet"}
          </p>
          <p className="mt-1.5 text-[14px] leading-normal text-night-soft">
            {proof
              ? proof.verifiedOnChain
                ? "Every gram is allocated in your name and included in the vault's signed statement."
                : "Your grams are allocated; the vault's next signed statement will include them."
              : "Buy some gold and check back here."}
          </p>
          {proof?.verifiedOnChain && reserve ? (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-night px-3 py-1.5 text-[12.5px] font-semibold text-night-gold">
              <Icon name="check" size={14} stroke={3} />
              Checked against the public ledger · {when(reserve.asOf)}
            </p>
          ) : null}
        </section>

        {reserve ? (
          <>
            <dl className="rounded-[22px] bg-night-raised px-[18px] py-1">
              {(
                [
                  ["Vault holds", grams(reserve.totalGramsInVault)],
                  ["Savers own", grams(reserve.tokenSupplyGrams)],
                  ["Attestation", `#${reserve.nonce}, signed by the vault`],
                  ["Last checked", when(reserve.asOf)],
                ] as const
              ).map(([k, v], i) => (
                <div key={k} className={`${row} ${i ? "border-t border-night-line" : ""}`}>
                  <dt className="text-night-soft">{k}</dt>
                  <dd className="text-right font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <div
              role="meter"
              aria-label="Backing"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(backing))}
              className="h-2 overflow-hidden rounded-[10px] bg-night-line"
            >
              <span
                className={`block h-full rounded-[10px] ${reserve.fullyBacked ? "bg-night-gold" : "bg-seal"}`}
                style={{ width: `${Math.min(100, backing)}%` }}
              />
            </div>
            <p className="-mt-1 text-[12.5px] text-night-soft">
              {reserve.fullyBacked
                ? "New purchases stop automatically if this ever drops below 100%. Selling always stays open."
                : "Below 100%: new purchases are paused until the vault is reconciled. Selling stays open."}
            </p>
            {reserve.explorerUrl ? (
              <a
                href={reserve.explorerUrl}
                className="flex h-14 items-center justify-center rounded-full font-bold text-cream shadow-[inset_0_0_0_2px_var(--color-cream)] hover:bg-night-raised"
              >
                Check it on chain ↗
              </a>
            ) : (
              <p className="text-center font-mono text-[13px] text-night-soft">
                Ledger record {shortHash(reserve.allocationsRoot)}
              </p>
            )}
          </>
        ) : (
          <p className="text-night-soft">
            The vault publishes its first attestation after the first purchase.
          </p>
        )}

        <details className="rounded-[20px] bg-night-raised px-[18px] py-3.5">
          <summary className="cursor-pointer font-bold">How this check works</summary>
          <div className="mt-2.5 space-y-2 text-sm leading-normal text-night-soft">
            <p>
              After every trade the vault signs its total and a fingerprint of every customer&apos;s
              gold. That statement is published to a public ledger, where nobody (not the bank, not
              the vault) can change it afterwards.
            </p>
            <p>
              Your share is one entry in it. The check above asks the ledger itself whether your
              entry is included, so you don&apos;t have to take the bank&apos;s word for it.
            </p>
            <p>
              This meets the AAOIFI Shariah Standard 57 requirement that gold is fully allocated to
              its owner.
            </p>
          </div>
        </details>
      </div>
    </div>
  );
}
