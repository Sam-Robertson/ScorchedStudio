// app/group-events/GroupPricingSection.tsx
"use client";

import Container from "@/components/ui/Container";
import { vulfMono } from "@/app/fonts";

type PriceTier = { range: string; price: string };

const STANDARD_TIERS: PriceTier[] = [
  { range: "<10 people", price: "$15 / person" },
  { range: "11-25 people",    price: "$14 / person" },
  { range: "26–35 people",    price: "$13 / person"  },
  { range: "36–45 people",    price: "$12 / person"  },
  { range: "46+ people",      price: "$11 / person"  },
];

export default function GroupPricingSection() {
  return (
    <section className="mt-20 md:mt-20 py-8 md:py-12">
        <Container>
            <h2 className="h2 text-center font-bold">Group Pricing</h2>

            <p className="mt-4 md:mt-5 text-center font-display text-[17px] leading-relaxed">
              Projects not included in pricing
            </p>

            <div className="mx-auto mt-14 w-full max-w-3xl">
            <div className="rounded-3xl border border-green bg-white shadow-sm overflow-hidden">

                {/* Card body with more padding */}
                <div className="p-8 md:p-10">
                <PricingTable title="Group Studio Entry" tiers={STANDARD_TIERS} />
                </div>
            </div>
            </div>

            {/* Notes */}
            <ul className="mt-10 space-y-3 text-[15px] text-neutral-700 max-w-2xl mx-auto list-disc list-inside">
            <li>
                Outside of normal business hour events cost an additional $50.
            </li>
            <li>
                Offsite events events cost an additional $150.
            </li>
            <li>
                Projects are not included in the pricing above.
            </li>
            </ul>
        </Container>
        </section>

  );
}

/* ---------- table inside the card ---------- */

function PricingTable({ title, tiers }: { title: string; tiers: PriceTier[] }) {
    return (
      <>
        <h3 className="h3 text-center font-bold capitalize">{title}</h3>
  
        <div className="mt-10 grid grid-cols-[1fr_auto] gap-y-3 md:gap-y-6 text-sm md:text-xl">
          <div className="font-sans font-bold">Group Size</div>
          <div className="font-sans text-right font-bold">Rate</div>
  
          {tiers.map((t) => (
            <Row key={`${title}-${t.range}`} left={t.range} right={t.price} />
          ))}
        </div>
      </>
    );
  }
  

function Row({ left, right }: { left: string; right: string }) {
  return (
    <>
      <div className={vulfMono.className}>{left}</div>
      <div className={`${vulfMono.className} text-right`}>{right}</div>
    </>
  );
}
