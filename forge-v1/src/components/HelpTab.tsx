// FORGE — Help & Guide tab
// Written for EVE Online players. No screenshots — uses CSS mockups that stay accurate.

import { type FC } from 'react';

const S = {
  page: {
    padding: '24px 28px',
    maxWidth: 880,
    margin: '0 auto',
    color: 'var(--color-text-primary)',
    fontSize: 13,
    lineHeight: 1.65,
  } as React.CSSProperties,
  h1: {
    fontSize: 20,
    fontWeight: 700,
    color: 'var(--color-accent-primary)',
    letterSpacing: 2,
    textTransform: 'uppercase' as const,
    marginBottom: 4,
  },
  tagline: {
    color: 'var(--color-text-secondary)',
    marginBottom: 28,
    fontSize: 13,
  },
  section: {
    marginBottom: 32,
    borderTop: '0.5px solid var(--color-border-light)',
    paddingTop: 20,
  },
  h2: {
    fontSize: 13,
    fontWeight: 700,
    color: 'var(--color-accent-primary)',
    letterSpacing: 1.5,
    textTransform: 'uppercase' as const,
    marginBottom: 10,
  },
  p: { marginBottom: 10 },
  ul: { paddingLeft: 18, marginBottom: 10 },
  li: { marginBottom: 5 },
  kbd: {
    display: 'inline-block',
    background: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 3,
    padding: '1px 6px',
    fontSize: 11,
    fontFamily: 'var(--font-mono, monospace)',
    color: 'var(--color-text-primary)',
    verticalAlign: 'middle',
  } as React.CSSProperties,
  tip: {
    background: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-light)',
    borderLeft: '3px solid var(--color-accent-primary)',
    borderRadius: 4,
    padding: '10px 14px',
    marginBottom: 12,
    fontSize: 12,
    color: 'var(--color-text-secondary)',
  } as React.CSSProperties,
  mockup: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    background: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 4,
    padding: '6px 10px',
    fontSize: 12,
    marginBottom: 8,
  } as React.CSSProperties,
  label: {
    color: 'var(--color-text-tertiary)',
    fontSize: 11,
    letterSpacing: 0.5,
  },
  select: {
    background: 'var(--color-bg-primary)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 3,
    padding: '2px 6px',
    fontSize: 12,
    color: 'var(--color-text-primary)',
  } as React.CSSProperties,
  aiPrompt: {
    display: 'block',
    background: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 4,
    padding: '7px 12px',
    marginBottom: 6,
    fontSize: 12,
    fontStyle: 'italic',
    color: 'var(--color-text-secondary)',
  } as React.CSSProperties,
  grid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 12,
    marginBottom: 12,
  } as React.CSSProperties,
  card: {
    background: 'var(--color-bg-secondary)',
    border: '1px solid var(--color-border-light)',
    borderRadius: 4,
    padding: '10px 14px',
  } as React.CSSProperties,
  cardTitle: {
    fontWeight: 700,
    fontSize: 12,
    marginBottom: 4,
    color: 'var(--color-text-primary)',
  },
  bpBadge: (color: string) => ({
    display: 'inline-block',
    fontSize: 10,
    fontWeight: 700,
    padding: '1px 5px',
    borderRadius: 3,
    background: color,
    color: '#fff',
    marginRight: 4,
    verticalAlign: 'middle',
  } as React.CSSProperties),
};

const Section: FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={S.section}>
    <div style={S.h2}>{title}</div>
    {children}
  </div>
);

const HelpTab: FC = () => (
  <div style={S.page}>

    <div style={S.h1}>F.O.R.G.E. — Pilot's Guide</div>
    <div style={S.tagline}>
      Fabrication, Operations, Resource &amp; Guidance Engine — your AI-powered EVE manufacturing intelligence tool.
    </div>

    {/* ── What is FORGE ── */}
    <Section title="What is FORGE?">
      <p style={S.p}>
        FORGE connects to your EVE Online character via the official ESI API (read-only). It pulls your assets,
        blueprints, active industry jobs, skills, wallet balance, loyalty points, and standings —
        then uses live market data to calculate <strong>real profit figures</strong>, not guesses.
      </p>
      <p style={S.p}>
        FORGE <strong>never sees your password</strong> and cannot perform any in-game action whatsoever.
        It is a read-only intelligence tool. Your EVE credentials only ever go to CCP's login page.
      </p>
      <div style={S.tip}>💡 Add multiple characters (industry alts, corp directors) using <strong>+ Add Character</strong>
        in the left panel. FORGE merges their blueprints and assets so you see your entire industrial empire at a glance.</div>
    </Section>

    {/* ── Start here ── */}
    <Section title="Start Here">
      <ol style={S.ul}>
        <li style={S.li}><strong>⟳ Refresh my data</strong> (top right) re-reads your assets, blueprints, jobs and wallet without logging in again.</li>
        <li style={S.li}><strong>Fill in ⚙ One-Time Setup</strong> (second in the menu): where you build, your rigs, tax and haulage.
          You only do this again if something changes.</li>
        <li style={S.li}><strong>Pick your hubs</strong> in the strip at the top of a page: where you buy materials and where you sell.</li>
        <li style={S.li}><strong>Click any item</strong> to open its <strong>True Profit</strong> on the right: what you would really
          make, after materials, job fees, sales fees, invention and haulage. The lists show the same figure.</li>
      </ol>
    </Section>

    {/* ── One-Time Setup ── */}
    <Section title="⚙ One-Time Setup">
      <p style={S.p}>
        Everything about <em>how you build</em> lives on this page. FORGE uses it for every profit figure.
        Market hubs are not set here; you choose those on each page.
      </p>
      <p style={S.p}>
        Change what you need, then press <strong>Save setup</strong>. <strong>Discard changes</strong> puts back what you
        saved last, and leaving the page without saving does the same. Your current build system also shows in the top
        bar: click it to come back here.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Your costs</strong> (top of the page): your broker fee, sales tax, system job cost and facility
          tax, once you have saved a setup.</li>
        <li style={S.li}><strong>Manufacturing system</strong>: where you build. Each system charges its own job fee (the
          <em> system cost index</em>), so busy systems cost more.</li>
        <li style={S.li}><strong>Structure type</strong>: Raitaru, Azbel and Sotiyo each save 1% of materials, build 15% / 20% / 30%
          faster and take 3% / 4% / 5% off the system's job fee. An NPC station gives no bonus.</li>
        <li style={S.li}><strong>Rigs</strong>: up to 3, in the size your structure takes (Raitaru M, Azbel L, Sotiyo XL). A rig
          only helps the item types it is built for, and is stronger in lowsec (×1.9) and nullsec or wormholes (×2.1).</li>
        <li style={S.li}><strong>"Is it still correct?"</strong>: if at least two other pilots report the same rigs and tax for your
          system and structure type, FORGE offers them. Nothing is filled in unless you say yes, and nothing is kept until
          you save. It's anonymous.</li>
        <li style={S.li}><strong>Facility tax</strong>: what the structure's owner charges, up to 10%. NPC stations always charge
          0.25%, added for you. If you have jobs running, an <em>install-cost check</em> compares FORGE's estimate with what
          you were really charged, so a wrong setting stands out.</li>
        <li style={S.li}><strong>Reactions</strong>: reactions run in a refinery, so they have their own part: Athanor or Tatara,
          system, tax and up to 3 reactor rigs. Refineries don't work in highsec. A Tatara is 25% faster. Leave it empty and
          only your Reactions skill counts.</li>
        <li style={S.li}><strong>Haulage</strong>: tick <em>Haulage Costs</em> and set your rates to include freight in True Profit.
          <em> Materials in</em> is the trip from where you buy to where you build (including anything that has to come from
          Jita). <em>Goods out</em> is the trip from where you build to where you sell.</li>
        <li style={S.li}><strong>Refining</strong>: up to 5 places you refine (an NPC station, or your Athanor or Tatara with its
          system and rigs), which one is the default, and which character does the refining. That character&apos;s skills and
          implant set your yield.</li>
      </ul>
    </Section>

    {/* ── Hub selectors ── */}
    <Section title="Where You Buy and Sell">
      <p style={S.p}>
        Pages that price things have a strip across the top. Your hubs are shared: change one and every page uses it.
      </p>

      <div style={S.mockup}>
        <span style={S.label}>BUY REQUIRED MATERIALS FROM</span>
        <span style={S.select}>◎ Jita ▾</span>
        <span style={{ color: 'var(--color-text-tertiary)', fontSize: 11 }}>→ BUILD IN your system →</span>
        <span style={S.label}>SELL FINISHED ITEMS AT</span>
        <span style={S.select}>◎ Amarr ▾</span>
      </div>

      <ul style={S.ul}>
        <li style={S.li}><strong>Market Opportunities, My Blueprints, Queue Planner</strong>: buy and sell.</li>
        <li style={S.li}><strong>PI Colonies</strong>: values your planets at the selling hub you last picked.</li>
        <li style={S.li}><strong>Research ROI, Corp, LP Store</strong>: sell only.</li>
        <li style={S.li}><strong>Appraise, Station Trading, Inter-Hub Arbitrage, PI Planner</strong>: have their own choices on the page.</li>
        <li style={S.li}>C-J6MT only appears if your character can dock there.</li>
      </ul>

      <p style={S.p}><strong>Sell, or use in further manufacturing?</strong></p>
      <p style={S.p}>
        On Market Opportunities and My Blueprints you can switch from <em>Sell</em> to <em>Use in further manufacturing</em>,
        for things you build to put into something else. Each row then says <strong>Make</strong> or <strong>Buy</strong> and
        how much that saves on one run. Click a row to see both costs side by side, with haulage, and what you would make by
        selling it instead.
      </p>

      <p style={S.p}><strong>When a hub doesn't have what you need:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>Every hub is priced from <strong>its own market</strong> — its own prices, its own stock and its own daily volume.</li>
        <li style={S.li}>If your <strong>buying</strong> hub has none of a material for sale, or not enough for the job, FORGE prices
          what the hub <em>can</em> supply at the hub's price and the rest at <strong>Jita's current price</strong>,
          and tells you in an amber notice. Those materials are marked <strong>J</strong> in the materials list:
          you'll have to import or manufacture them.</li>
        <li style={S.li}>If your <strong>selling</strong> hub has none of the finished item listed, the sale price is Jita's current
          lowest sell, and fees and freight assume you sell it at Jita.</li>
        <li style={S.li}>A <strong>J</strong> next to a "sellable per day" number means there's no trading data for that hub
          yet, so you're seeing Jita's volume.</li>
        <li style={S.li}><strong>Daily volume</strong> is everything traded in the last 30 days divided by 30. Days with no trades
          count as zero, so a market that only trades now and then isn't made to look busy. Volumes refresh once a day.</li>
      </ul>
      <p style={S.p}><strong>Fees at each hub</strong> follow CCP's rules, using your own skills and standings:</p>
      <ul style={S.ul}>
        <li style={S.li}><strong>NPC hubs</strong> — broker fee from Broker Relations and your standings with the station's faction
          and corporation; sales tax from Accounting.</li>
        <li style={S.li}><strong>C-J6MT Keepstar</strong> — broker fee is the owner's 1.5% plus CCP's 0.5% charge in every
          player structure = <strong>2.0%</strong>. Standings don't change it.</li>
        <li style={S.li}><strong>Amarr (Emperor Family Academy)</strong> — CCP's <em>Fractured Skies</em> offer halves sales tax
          and broker fees there from 10 Nov 2026 to 10 May 2027. FORGE applies it on those dates and stops on its own afterwards.</li>
        <li style={S.li}>If a hub's prices are still loading you'll see "loading" — FORGE never shows another hub's prices
          under the wrong name.</li>
      </ul>
      <div style={S.tip}>💡 Importing from Jita costs money. Set your haulage costs in <strong>⚙ One-Time Setup → Haulage</strong>{' '}
        (the amber notice has a shortcut link) and True Profit will include the freight for the Jita leg
        using your <strong>Materials in</strong> rates.</div>
    </Section>

    {/* ── Market Opportunities ── */}
    <Section title="Market Opportunities">
      <p style={S.p}>
        Ranks items you could build, using live prices. Each row shows <strong>True Profit</strong>: the same figure you get
        when you click it, with materials, job fees, sales fees, invention and haulage taken off. Rows show <em>…</em> while
        they are being worked out, and <em>—</em> if something has no price.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Blueprints you don&apos;t own</strong> are worked out at ME 0 / TE 0. Rows marked <em>Your BP</em> use
          your own blueprint&apos;s ME and TE. All rows use your skills, structure and rigs.</li>
        <li style={S.li}><strong>Sorting</strong> works on the rows loaded so far. Which items load first is chosen on profit before
          fees, so use <em>Load more</em> or search if you want to look further.</li>
        <li style={S.li}><strong>Rows marked <em>your build choices</em></strong> include components you set to Build yourself
          (see below). Hover the marker to see which ones. Their build time is added to the hours behind ISK/hr.</li>
        <li style={S.li}><strong>True Profit</strong>: what one run really makes you.</li>
        <li style={S.li}><strong>Margin %</strong>: that profit as a share of the sale price. Higher means more room if prices drop.</li>
        <li style={S.li}><strong>ISK/hr</strong>: True Profit for each hour of build time. <em>Usually the best column to sort by.</em></li>
        <li style={S.li}><strong>Owned</strong>: whether you have an original (BPO) or a copy (BPC).</li>
        <li style={S.li}>Items nobody builds say where they come from instead (planets, ore, ice, moons, salvage).</li>
        <li style={S.li}>If a material has no price anywhere, no profit is shown. FORGE never treats an unknown cost as free.</li>
        <li style={S.li}>Signed out, the list shows a rough estimate before fees, tax and job costs, and says so.</li>
      </ul>

      <p style={S.p}><strong>Build it or buy it, component by component:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>In an item&apos;s materials list, every component you hold a blueprint for has a small <strong>Buy | Build</strong>
          switch (Buy is lit in blue by default, Build in amber). Hover it to see what one unit costs to buy at the hub and to build. Without a blueprint it is greyed out
          (&quot;no blueprint&quot;) and the component is bought.</li>
        <li style={S.li}>Switch to <em>Build</em> and that component&apos;s own materials, its job fee and its build time count instead of its
          price. Open the <strong>▸ chain</strong> to switch the components inside it too, as deep as it goes.</li>
        <li style={S.li}>It uses <strong>your blueprint&apos;s ME and TE</strong> for that component (ME 0 if it is unresearched), your skills and
          your structure, and counts whole job runs.</li>
        <li style={S.li}>The choice is remembered <strong>per component, not per item</strong>: tick Photon Microprocessor once and it
          applies to every ship that uses it, in the lists and in True Profit.</li>
        <li style={S.li}><strong>Your choices are saved in this browser only</strong>. A different browser or computer starts with everything
          bought. The AI advisor <strong>does</strong> use them: each message you send carries your choices, so its profit figures count
          the components you build.</li>
      </ul>

      <p style={S.p}><strong>The True Profit panel</strong> (right-hand side):</p>
      <ul style={S.ul}>
        <li style={S.li}>Takes everything off: materials, job fees, sales fees, invention and haulage.</li>
        <li style={S.li}><strong>Suggested sell price</strong> sits under True Profit: the cheapest sell order at your selling hub
          (Jita&apos;s if the hub has none). Hover it to see where it comes from and your break-even price.</li>
        <li style={S.li}>Buys every component unless you ticked <em>build</em> on it; a note says which ones are built, and the
          ISK/hr covers the whole chain&apos;s hours.</li>
        <li style={S.li}>Pick a character in its drop-down to use <em>that</em> character&apos;s skills and fees.</li>
        <li style={S.li}><strong>Implants</strong>: your plugged-in ones are used unless you pick others or <em>No implants</em>. They
          change build time only, so they move ISK/hr, not cost. Reactions don&apos;t use them.</li>
        <li style={S.li}><strong>Decryptor</strong> (invented items): picked in the panel.</li>
        <li style={S.li}>The character, implants and decryptor you pick here <strong>apply on every page</strong>, so an item shows the
          same figure wherever you look. They last until you reload.</li>
        <li style={S.li}><strong>Invention, Materials and Refining</strong> are boxes you open and close. Each shows its key figure
          while closed.</li>
        <li style={S.li}><strong>Refining</strong> (items that can be refined): what one batch gives you at your saved location and
          your refiner&apos;s skills. With nothing saved it assumes a 50% NPC station and says so. You can also try a different
          refining implant (ore and ice).</li>
        <li style={S.li}><strong>Amber boxes</strong> say when a figure rests on an assumption, such as a material priced at Jita.
          Read them before trusting the number.</li>
      </ul>
    </Section>

    {/* ── Your Blueprints ── */}
    <Section title="My Blueprints">
      <p style={S.p}>
        Shows every blueprint across all your logged-in characters with its True Profit.
        Sort by ISK/hr, margin, total profit, ME level, or name.
      </p>
      <p style={S.p}>
        The figures use each blueprint&apos;s own ME and TE, your skills, structure and rigs, with job fees, sales fees,
        invention and haulage taken off. They match the item panel. Where you hold several copies, the best one is used.
      </p>
      <p style={S.p}><strong>Blueprint icon types:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}><span style={S.bpBadge('#2563eb')}>BPO</span> <strong>Blueprint Original</strong> — permanent, can be researched to higher ME/TE levels, can produce unlimited copies.</li>
        <li style={S.li}><span style={S.bpBadge('#6b7280')}>BPC</span> <strong>Blueprint Copy</strong> — finite number of runs remaining. Cannot be researched. Cheaper to acquire.</li>
        <li style={S.li}>Reaction Formulas (teal icon) and Sleeper Data Interfaces (orange icon) follow the same BPO/BPC rules.</li>
      </ul>
      <ul style={S.ul}>
        <li style={S.li}><strong>Can Build Now</strong> — only shows blueprints you could start building right now: either you
          already own <em>all</em> the materials (across your characters' combined assets), or you're missing some but your
          wallet can afford to buy the rest. Missing materials are priced at the cheapest sell orders at your buying hub
          (Jita's price for anything the hub doesn't stock).</li>
        <li style={S.li}>It&apos;s an estimate: it counts one run&apos;s materials at your blueprint&apos;s ME (not structure or rig
          savings), it doesn't check skills, install fees or freight, and items locked in Asset Safety don't
          count as owned. If prices are still loading the pill may briefly show nothing, then fills in by itself.</li>
        <li style={S.li}>If <strong>Can Build Now</strong> is ticked and you see a blueprint, but the right panel shows
          a red "Missing Materials" warning — check whether you also see a green <em>"You have enough ISK to buy the missing materials"</em> message.
          This means your wallet covers the shortfall; use the <strong>📋 Multibuy</strong> button to copy the shopping list for EVE's Multibuy window.</li>
        <li style={S.li}><strong>ME level</strong> — material efficiency research level. ME 10 is the maximum for T1 items.
          Even ME 5 meaningfully reduces material cost on expensive T2 products.</li>
        <li style={S.li}><strong>Invented T2 copies</strong> always come out at ME 2 / TE 4, plus whatever your decryptor adds,
          and True Profit uses exactly that. The invention fee is worked out the way CCP does it: 2% of the T2 item's value,
          on the system's invention cost index. The chance shown on an item page includes your science and encryption skills.</li>
      </ul>
      <p style={S.p}><strong>Blueprints in Asset Safety:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>When a structure is destroyed (or you trigger Asset Safety by hand), its contents are bundled into an
          <em> Asset Safety Wrap</em>. Anything in a wrap — including blueprints — is locked until you release it, so it
          can't be used to build anything.</li>
        <li style={S.li}>FORGE therefore <strong>leaves those blueprints out</strong>: they aren't listed here, don't count as owned,
          and aren't offered by the Queue Planner or the AI advisor. An amber note at the top of this tab says how many are hidden.</li>
        <li style={S.li}>Once you release them in-game (15% of their value to a station in another system, 0.5% within the same system)
          they appear here again automatically. The <strong>My Assets</strong> tab shows what the release would cost.</li>
      </ul>
    </Section>

    {/* ── Components ── */}
    <Section title="Components">
      <p style={S.p}>
        Every component you can build, by group. <strong>In stock</strong> shows how many your loaded characters hold
        (a dash means none), and a <strong>Blueprint</strong> tag marks the ones you hold a blueprint for. Search, filter or
        sort, open one to see its production chain, and type how many you want.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Shopping list</strong>: a quantity puts the component on it. <strong>Buy</strong> lists the part; <strong>Build</strong> (needs the blueprint) lists its ingredients instead.</li>
        <li style={S.li}>The list stays on screen as you scroll. On a narrow window it sits under the components, and a bar at the bottom shows the total; click it to jump to the list.</li>
        <li style={S.li}><strong>Use my stock | Buy all</strong>: take what you already own, wherever it sits, off what you buy, or ignore it. It never reduces the number you typed.</li>
        <li style={S.li}>A material you own also has its own <strong>use mine | buy</strong> (<em>use mine | build all</em> for a part you're building), for stock you're saving for something else. The reset line at the foot of the list clears these.</li>
        <li style={S.li}>The item panel and Queue Planner follow the same stock choices, and say when your stock is being ignored.</li>
        <li style={S.li}><strong>Hauling</strong> is one trip from your buying hub, using your haulage settings. Anything the hub can&apos;t supply comes from Jita as a second trip, on its own line.</li>
        <li style={S.li}>The purple <strong>↗</strong> beside a component part in any chain opens it here.</li>
        <li style={S.li}>Chain figures use True Profit's calculation: your ME, structure, rigs and Buy | Build choices, before hauling.</li>
      </ul>
    </Section>

    {/* ── Research ROI ── */}
    <Section title="Research ROI">
      <p style={S.p}>
        Shows which of your BPOs are worth researching to ME 10. For each blueprint: ISK saved per run once it reaches
        ME 10, and how long the research takes. The saving follows the game's rounding (materials are rounded once per
        job, so it's averaged over a 10-run job; small quantities often only save on bigger jobs). The time uses CCP's
        research table and your own Metallurgy and Advanced Industry skills. Savings include your structure and rigs.
        Research structure time bonuses are not included.
      </p>
      <div style={S.tip}>💡 Material prices come from your <strong>selling</strong> hub. Research job fees aren't included —
        they're small next to the saving on most blueprints.</div>
    </Section>

    {/* ── My Assets ── */}
    <Section title="My Assets">
      <p style={S.p}>
        Shows every item across all your characters' hangars, grouped by station or structure.
        Locations are <strong>collapsed by default</strong> — click a location header to expand it and see what's inside.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Search</strong> — type an item name, or a type such as <em>ships</em>, <em>rigs</em>, <em>boosters</em>,
          <em> minerals</em> or <em>ore</em> to list everything of that kind. Press <kbd style={S.kbd}>Enter</kbd> to open every
          location with a match. Hover the Search button for the list of types.</li>
        <li style={S.li}><strong>Fitted ships</strong> — fittings, drones and cargo are shown under their ship, joined by a line.</li>
        <li style={S.li}><strong>Sort pills</strong> — Location sorts groups alphabetically; Quantity sorts groups by
          total items; Item sorts rows within each group by name.</li>
        <li style={S.li}><strong>Blueprint icons</strong> — blueprints appear with their correct icon:
          blue = BPO, pale = BPC, teal = Reaction Formula, orange = Sleeper blueprint.</li>
        <li style={S.li}><strong>Click any item</strong> to open its market data and True Profit panel on the right.</li>
        <li style={S.li}><strong>Hide Asset Safety</strong> pill — items locked in Asset Safety wraps are hidden by default because
          you can't use them. Switch the pill off to see them in their own groups, labelled <em>Asset Safety</em>.</li>
      </ul>
      <p style={S.p}><strong>Asset Safety:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>Asset Safety isn't a station — it's a wrap that holds your items until you release them. After 20 days
          the game moves it to an NPC station in a nearby system, but the items stay locked inside until you pay to release them.</li>
        <li style={S.li}>Items in Asset Safety are <strong>kept out of every calculation</strong>: they don't count as materials you
          own, don't reduce a shortfall, and don't make anything "Can Build Now".</li>
        <li style={S.li}>When you have items in Asset Safety, an amber box shows their value at <strong>current Jita prices</strong> and the
          release cost — <strong>15%</strong> of the value to a station in another system, or <strong>0.5%</strong> to a station in the
          same system as the original structure (you can choose that after 5 days). CCP actually bases the fee on average market
          prices, so treat FORGE's figure as an estimate.</li>
      </ul>
      <p style={S.p}><strong>Sending items to Appraise:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}><kbd style={S.kbd}>Ctrl+click</kbd> a row to add it to your selection (amber highlight). Click again to deselect.</li>
        <li style={S.li}><kbd style={S.kbd}>Shift+click</kbd> selects every row between your first click and this one.</li>
        <li style={S.li}><kbd style={S.kbd}>Left-click</kbd> alone opens the item's detail panel on the right — it does <em>not</em> clear your multi-selection.</li>
        <li style={S.li}>Once items are selected an <strong>Appraise →</strong> button appears in the toolbar.
          Clicking it takes you straight to the Appraise tab with those items pre-loaded and valued
          at your chosen hub. See the <strong>Appraise</strong> section below for what you can do there.</li>
      </ul>
      <div style={S.tip}>💡 To value an entire location: expand it, Ctrl+click the first row, then Shift+click the
        last row to select everything in one go.</div>
    </Section>

    {/* ── Appraise ── */}
    <Section title="Appraise">
      <p style={S.p}>
        The Appraise tab values any list of items using FORGE's own live market data — the same prices
        that drive every other calculation in the tool, updated every few minutes from ESI.
        Unlike external appraisal sites, FORGE also has <strong>C-J6MT Keepstar</strong> pricing if your
        character can dock there.
      </p>
      <p style={S.p}><strong>Two ways to load items:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}><strong>From Assets</strong> — select items in My Assets and click <strong>Appraise →</strong>.
          Items land in the Appraise tab pre-loaded with correct type IDs, ready to value instantly.</li>
        <li style={S.li}><strong>Blueprint copies</strong> (BPCs) are listed apart from originals and marked
          <em> copy · contract only</em>: copies can't be sold on the market, so they have no market value. Originals (BPOs)
          are valued at their market price like any other item.</li>
        <li style={S.li}><strong>Paste a list</strong> — copy items from anywhere in EVE (right-click a stack → Copy),
          paste into the text box, and click <strong>Appraise</strong>.
          FORGE accepts the standard EVE clipboard format: <em>Name[tab]Qty</em>, one item per line.</li>
      </ul>
      <p style={S.p}><strong>Hub selector and quick buttons:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}><strong>[Hub] Buy</strong> — the button names whichever hub is selected (Jita Buy, C-J6MT Buy…). It shows the value of your items at that hub's buy-order prices.
          This is what you'd receive selling to buy orders right now — instant, guaranteed ISK,
          but lower than the sell-order price. The number to use when a buyer offers to take your loot in bulk.</li>
        <li style={S.li}><strong>[Hub] Sell</strong> — shows the value at the selected hub's cheapest current sell-order price.
          This is what you could receive if you listed everything at market and were the cheapest seller.
          Higher than buy-order value, but not guaranteed — you have to wait for buyers to come to you.</li>
        <li style={S.li}>The <strong>Hub</strong> pills (Amarr, Dodixie, Hek, Rens, C-J6MT) let you price against any
          trade hub. Switching hub re-appraises immediately using cached data — no delay.</li>
      </ul>
      <p style={S.p}><strong>% adjustment:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>The <strong>80% / 85% / 90% / 95% / 100%</strong> pills multiply every displayed value
          by that percentage. 90% of Jita buy is the standard offer in null-sec loot-buying contracts
          ("blues loot" buyback programmes). Set the percentage first, then read off your buyback value.</li>
        <li style={S.li}>The column headers update to show the percentage, e.g. <em>"Jita buy (90%)"</em>, so the
          number is never ambiguous.</li>
      </ul>
      <p style={S.p}><strong>Exporting to Goonpraisal:</strong></p>
      <ul style={S.ul}>
        <li style={S.li}>Click <strong>📋 Copy as Multibuy list</strong> to copy your items in EVE's multibuy format
          (<em>Name x Qty</em>, one per line). You can paste this directly into Goonpraisal or the
          in-game Multibuy window (right-click market → Buy Items).</li>
        <li style={S.li}><strong>Open Goonpraisal ↗</strong> copies the list <em>and</em> opens the site in a new tab —
          paste immediately on arrival for a second opinion against Goonpraisal's own price feed.</li>
      </ul>
      <div style={S.tip}>💡 For null-sec loot buyback: use <strong>Jita Buy</strong> at <strong>90%</strong>.
        That combination shows exactly what most buyback programmes will pay for your haul —
        the big cyan number at the top is your cheque.</div>
    </Section>

    {/* ── Active Jobs ── */}
    <Section title="Active Jobs">
      <p style={S.p}>
        Lists all manufacturing, research, and reaction jobs currently running across all your characters.
        Each card shows the product being built, the job type (Manufacturing / ME Research / TE Research / Invention),
        quantity, and time remaining.
      </p>
      <ul style={S.ul}>
        <li style={S.li}>Time remaining counts down live while the tab is open.</li>
        <li style={S.li}><strong>Paused</strong> jobs (the structure went offline) and finished jobs waiting to be delivered
          (<strong>Done</strong>) are listed too — in game they still take up a slot until you deliver them, so FORGE's free-slot
          counts (Queue Planner, ticker) leave them out of the free slots as well.</li>
        <li style={S.li}>The ticker's <strong>Free slots</strong> pin counts manufacturing slots only — a reaction slot can't run a
          manufacturing job.</li>
      </ul>
      <div style={S.tip}>💡 Click any job to open that product's market and profit data in the right panel.</div>
      <div style={S.tip}>💡 Don't want to keep checking back? Hit <strong>Set up alerts</strong> at the top of the list and
        FORGE will tell you when they finish — see <strong>Job Notifications</strong> below.</div>
    </Section>

    {/* ── Job notifications ── */}
    <Section title="🔔 Job Notifications — Browser & Discord">
      <p style={S.p}>
        Every industrialist knows the feeling: you log back in and find your slots have been sitting idle for
        six hours because a batch of Ravens finished while you were at work. FORGE can give you a nudge the
        moment your jobs complete, so you can get back in and queue the next lot.
      </p>
      <p style={S.p}>
        Open <strong>Job notifications</strong> from <strong>Set up alerts</strong> on the Active Jobs tab, or from the
        <strong> 🔔 / 💬</strong> rows at the bottom of the left panel. You can use either option, or both.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>🔔 Browser</strong> — flip it <strong>ON</strong> and accept your browser's permission
          prompt. You'll get a pop-up on that PC even with the FORGE tab in the background. It's per browser, so turn it on
          on each machine you use.</li>
        <li style={S.li}><strong>💬 Discord</strong> — FORGE posts a message in a Discord channel of your choice, so the
          ping follows you to your phone. Great for a quick "jobs done" while you're ratting, mining or away from the desk.</li>
      </ul>

      <p style={{ ...S.p, marginTop: 16 }}><strong>Setting up Discord</strong> takes about a minute and needs no bot:</p>
      <ul style={S.ul}>
        <li style={S.li}>In Discord, open the settings of the channel you want the pings in (the ⚙ next to its name).
          You need to be allowed to manage webhooks there — your own server is the easy option.</li>
        <li style={S.li}>Go to <strong>Integrations → Webhooks → New Webhook</strong>, then <strong>Copy Webhook URL</strong>.</li>
        <li style={S.li}>Paste it into FORGE and hit <strong>Connect</strong>. FORGE posts a confirmation straight away,
          so you'll know at once if it's working.</li>
        <li style={S.li}>From then on you get one tidy message per check listing everything that finished, e.g.
          <em> "3 industry jobs complete — Raven, Drake, Caracal"</em>. Use <strong>Send a test</strong> any time,
          <strong> Use another channel</strong> to move it, or <strong>Turn off</strong> to stop.</li>
      </ul>
      <div style={S.tip}>💡 Corp industry channel? Point the webhook there and your whole corp sees jobs land —
        handy for shared builds or a director keeping an eye on the production line.</div>
      <div style={S.tip}>💡 Treat the webhook URL like a password for that channel: anyone who has it can post there.
        FORGE stores it encrypted and never shows it back to you, but don't paste it anywhere public. If it does leak,
        delete the webhook in Discord and connect a new one.</div>
      <div style={S.tip}>💡 FORGE learns about your jobs when you have it open, then checks every 5 minutes. So after you
        start new jobs in game, open FORGE once (or hit refresh) so it knows what to watch for — alts included.</div>
      <div style={S.tip}>💡 If you delete the webhook in Discord, FORGE notices, stops posting, and shows
        <strong> Needs attention</strong> in the window. Paste a fresh webhook URL to get the pings back.</div>
    </Section>

    {/* ── Queue Planner ── */}
    <Section title="Queue Planner">
      <p style={S.p}>
        Helps you fill your characters' available manufacturing slots with the most profitable jobs.
        It reads your current active jobs, calculates how many slots are free on each character,
        and recommends what to build next based on your blueprint library and current market prices.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Time horizon</strong> — how many hours ahead to plan. A 24-hour horizon plans jobs
          that will complete within the next day; 72 hours fills a long weekend queue.</li>
        <li style={S.li}><strong>Active slots</strong> show jobs currently running (greyed out — nothing to do).</li>
        <li style={S.li}><strong>Planned slots</strong> show the recommended next jobs. Each recommendation shows
          the product name, run count, and expected ISK/hr.</li>
      </ul>
      <ul style={S.ul}>
        <li style={S.li}>It prices materials with the same rules as True Profit: your <strong>buying</strong> hub first, anything it
          can't supply from Jita. Those materials are marked <strong>J</strong> in the shopping list and an amber note says how many
          you'd have to import. Each job's profit is its True Profit, and jobs that would lose money are left out.</li>
        <li style={S.li}>The shopping list buys every component, even ones you set to <em>Build</em>.</li>
        <li style={S.li}>Reaction jobs are timed with your Reactions skill plus your refinery and reactor rigs from One-Time Setup →
          Reactions (Advanced Industry doesn't speed up reactions in game) and priced on the system's reaction cost index. Blueprints locked in Asset Safety are never offered.</li>
      </ul>
      <div style={S.tip}>💡 Queue Planner only recommends blueprints you own. Add more characters and their
        blueprints appear automatically in the pool.</div>
    </Section>

    {/* ── PI ── */}
    <Section title="PI Colonies">
      <p style={S.p}>
        Planetary Industry (PI) lets your characters extract raw resources from planets and process them into
        manufactured goods — a passive ISK income stream that runs while you're offline.
      </p>
      <p style={S.p}>
        The PI Colonies tab shows all your active colonies across every character: which planet, its type
        (Barren, Gas, Ice, etc.), its upgrade level (which limits how many extractors and factories you can install),
        and the number of pins currently on it.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>POCO tax rate</strong> — enter the tax your alliance or the POCO owner charges
          for launching PI goods off the planet. This affects profitability calculations.</li>
        <li style={S.li}>Click any planet to see the list of blueprints (PI schematics) installed and their
          input/output materials.</li>
        <li style={S.li}><strong>Harvest figures are estimates</strong>: the average yield per cycle over the extractor's programme, so
          what you see in game on any one cycle will differ.</li>
        <li style={S.li}><strong>Est. daily value</strong> — each product is valued once, at your selling hub's sell price (Jita's if the hub has none), on what is left
          after the planet's own factories use it. As in game, factories fed by their own planet run only as fast as that planet supplies
          them (for example 2 Water factories can keep 3 Coolant factories busy two-thirds of the time). A <strong>negative
          line</strong> (<em>short …/day</em>) is an input the planet makes none of: it has to come from another planet or be
          bought, so it counts against that planet; if another of your planets has it spare, that planet counts it as spare
          output at the same price and the two cancel out in the portfolio total. Hover a line for the detail.</li>
      </ul>
    </Section>

    {/* ── PI Planner ── */}
    <Section title="PI Planner">
      <p style={S.p}>
        If you're setting up PI from scratch or optimising an existing chain, the PI Planner tells you
        <em> which planet in a given region</em> is best suited to produce a target PI product chain.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Select a region</strong> and a <strong>target product</strong> (P1 through P4).
          The planner evaluates every planet in the region against the resource requirements for the full production chain.</li>
        <li style={S.li}>Results rank planets by how many of the required P0 raw materials are available locally,
          minimising the number of planets you need in your chain.</li>
        <li style={S.li}><strong>Saved plans</strong> (right-hand side): each character can keep up to 3. Fill in the
          planner and click <em>Save as plan</em>. Click a saved plan to bring it back; the one you used last opens by
          itself next time. Switch character in the sidebar to see that character's plans.</li>
      </ul>
      <div style={S.tip}>💡 The closer a planet can supply all its own inputs, the cheaper your PI setup to run —
        fewer customs office trips, simpler logistics.</div>
    </Section>

    {/* ── Corp ── */}
    <Section title="Corp">
      <p style={S.p}>
        If you hold a Director or equivalent role in your corporation, the Corp tab gives you a read-only view of
        your corporation's blueprint and asset library — the same grouped display as Your Blueprints and
        My Assets, but for corp hangars.
      </p>
      <p style={S.p}>
        Corporation blueprints that are locked in a corp Asset Safety wrap are not offered by the Queue Planner or the AI advisor.
      </p>
      <div style={S.tip}>💡 Corp access requires a character with Director-level ESI permissions logged in.
        If you see "Director access required", add or re-authorise a Director character via Add Character.</div>
    </Section>

    {/* ── Station Trading ── */}
    <Section title="Station Trading">
      <p style={S.p}>
        Station trading means placing buy orders at a station, then relisting what you bought as sell orders
        at a higher price — pure market play, no manufacturing involved. FORGE finds the items with the
        widest spreads so you know where to put your ISK to work.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Hub picker</strong> — which station to trade at. Separate from the hubs you pick on other pages.</li>
        <li style={S.li}><strong>Min margin %</strong> — hides thin margins, measured after broker fees and sales tax. 5–10% is typical for active items;
          high-margin items usually trade less frequently.</li>
        <li style={S.li}><strong>Capital / cycle</strong> — how much ISK you want to commit. Affects the
          "max buys" estimate per item.</li>
        <li style={S.li}><strong>My Orders</strong> sub-tab shows your live market orders with undercut alerts.
          A red indicator means a competitor is already cheaper than you — checked against the hub the order is
          actually at. Orders outside the FORGE hubs get no undercut check.</li>
      </ul>
    </Section>

    {/* ── Inter-Hub Arb ── */}
    <Section title="Inter-Hub Arbitrage">
      <p style={S.p}>
        Inter-hub arbitrage (inter-hub arb) means buying an item cheap at one trade hub and hauling it to
        another hub to sell at a higher price. FORGE compares prices across all major hubs simultaneously
        to find the best opportunities.
      </p>
      <ul style={S.ul}>
        <li style={S.li}><strong>Buy from / Sell into</strong> — the two hubs you're comparing. Use the ⟺ button to swap.</li>
        <li style={S.li}><strong>Min margin</strong> — minimum spread percentage. Set higher to filter out marginal deals.</li>
        <li style={S.li}><strong>Buy side</strong> — only items you can actually buy right now (live sell orders) are listed. Profit
          is after the sales tax for filling a buy order — your own Accounting rate when you're logged in (no broker fee:
          you're selling into an existing order).</li>
        <li style={S.li}>Click any row for the full breakdown. Set your hauling in <strong>⚙ Configure haulage</strong>: the
          haul cost per unit is <em>one trip's cost shared by the units on that trip</em> — up to the courier's volume and
          collateral limits and about one day's traded volume.</li>
      </ul>
      <div style={S.tip}>💡 Jita → Amarr is the classic route. Check Jita → Dodixie for Gallente ship and module items —
        local buyers often pay a premium.</div>
    </Section>

    {/* ── LP Store ── */}
    <Section title="LP Store">
      <p style={S.p}>
        Loyalty Points (LP) are earned by running NPC missions. The LP Store lets you spend them on exclusive
        items — faction ships, modules, implants, and blueprints — which you then sell on the market.
        FORGE finds the redemptions with the best ISK-per-LP ratio across every NPC corporation store.
      </p>
      <ul style={S.ul}>
        <li style={S.li}>Select a faction to see its store. Items are sorted by <strong>ISK/LP</strong> — higher is better.</li>
        <li style={S.li}><strong>Can afford</strong> highlights — items where you have both enough LP and enough ISK to redeem right now.</li>
        <li style={S.li}>ISK/LP calculations use your <strong>selling</strong> hub price. Switch hubs to see how redemption
          value changes by market.</li>
        <li style={S.li}>Blueprint offers from LP stores are always BPCs — shown with the pale BPC icon.</li>
        <li style={S.li}>If a <strong>required item</strong> has no sell order at the hub it shows <em>(no price)</em>, and that
          offer's ISK/LP shows — because its real cost is unknown.</li>
      </ul>
      <div style={S.tip}>💡 Faction warfare LP stores (Caldari Navy, Federation Navy, etc.) typically offer the
        best ISK/LP for popular T2 BPCs and implants. Run the numbers before redeeming anything.</div>
    </Section>

    {/* ── AI Advisor ── */}
    <Section title="AI Advisor — Getting the Most Out of It">
      <p style={S.p}>
        The <strong>Ask F.O.R.G.E. AI</strong> button opens the AI advisor. It has full access to your
        assets, blueprints, skills, wallet, active jobs, LP balances, and live market prices. It also looks up item sizes,
        compression, refining yields, what an item is used in, PI recipes and planets, and station trading at any hub. It can also look up
        where your assets are, corp assets and jobs, your queue plan, research, appraisals, your setup and your PI plans, and it knows
        which item you have open. It is
        specifically tuned to answer EVE manufacturing and market questions — nothing else.
      </p>
      <p style={S.p}><strong>Example prompts that work well:</strong></p>
      <span style={S.aiPrompt}>"What's the most profitable T2 module I can build right now?"</span>
      <span style={S.aiPrompt}>"I have 2 billion ISK — what should I manufacture at Jita to maximise ISK/hr?"</span>
      <span style={S.aiPrompt}>"Which of my blueprints is closest to being fully material-complete?"</span>
      <span style={S.aiPrompt}>"Compare profit for Raven vs Drake across all hubs."</span>
      <span style={S.aiPrompt}>"What LP store gives the best ISK/LP for my current balances?"</span>
      <span style={S.aiPrompt}>"Is it worth researching my Machariel BPO to ME 10?"</span>
      <span style={S.aiPrompt}>"What items should I haul from Jita to Amarr this week?"</span>
      <span style={S.aiPrompt}>"Which of my PI colonies is producing the most valuable output?"</span>

      <div style={S.tip}>💡 The AI uses your <strong>real character data</strong>. Tell it your budget,
        your available manufacturing slots, and your preferred activity (manufacturing, reactions, hauling, trading)
        for specific, actionable recommendations rather than generic advice.</div>
      <div style={S.tip}>💡 The AI only answers EVE industry and market questions. Combat, ship fittings, and
        lore are outside its scope.</div>
    </Section>

    {/* ── Managing Characters ── */}
    <Section title="Managing Multiple Characters">
      <p style={S.p}>
        Open <strong>Manage</strong> next to your character card in the left panel to add, remove, or switch
        your primary character. The window stays open while you add characters one after another; close it with
        <strong> ×</strong> or by clicking outside it.
      </p>

      <div style={S.tip}>💡 FORGE remembers each character's skills, so fees and build times stay correct for every character you pick
        in the <strong>True Profit</strong> drop-down. After an update, log in (or refresh) once so every character's skills are saved —
        until then the panel says the skills aren't loaded and uses untrained levels.</div>

      <div style={S.tip}>💡 Each <strong>+ Add Character</strong> click is a real EVE SSO login for that
        character — CCP's own login page, never FORGE. FORGE only ever receives a short-lived access token
        from CCP, never your password.</div>

      <p style={{ ...S.p, marginTop: 16 }}>
        <strong>🔑 Remember my characters</strong> (toggle at the top of Manage Characters) saves you from
        re-adding your whole roster every time your main logs back in:
      </p>
      <ul style={S.ul}>
        <li style={S.li}>Up to 30 alts can be remembered. If one can&apos;t be saved, FORGE says why.</li>
        <li style={S.li}>FORGE logs you out after 20 minutes without activity, and after 1 hour in any case.</li>
        <li style={S.li}>Turn it <strong>on</strong> once, then add characters as normal — from then on, each one
          you add is remembered under your current main character.</li>
        <li style={S.li}>Next time your main logs in, FORGE shows a list of remembered characters and lets you
          pick which ones to reload — instantly, with <strong>no SSO redirect</strong> for any of them.</li>
        <li style={S.li}>You can also reload a single remembered character mid-session from Manage Characters
          any time, without waiting for the next login.</li>
        <li style={S.li}>Turning the toggle <strong>off</strong> immediately forgets every character remembered
          under that main — nothing lingers once you switch it off.</li>
        <li style={S.li}>Logging out does <em>not</em> forget your remembered characters — only the toggle or the
          per-character <strong>Forget</strong> button does.</li>
      </ul>
      <div style={S.tip}>💡 This is genuinely secure, not just "saved in the browser": FORGE stores an
        encrypted credential for each remembered character on its own server (never your password, never
        readable by FORGE staff without the encryption key), separately from the tab you're using — closing
        the browser or clearing site data doesn't lose them. Only characters <em>you</em> personally log into
        via CCP's own SSO screen can ever be remembered; FORGE has no way to add a character without that
        character's own login.</div>
      <div style={S.tip}>💡 A remembered character occasionally needs re-adding via <strong>+ Add Character</strong>{' '}
        instead of the one-click reload — shown as "Re-auth needed". This happens if EVE Online starts requiring
        a new permission FORGE didn't have when the character was first remembered, or if the character has been
        sold or transferred to a different account.</div>
    </Section>

    {/* ── Tips ── */}
    <Section title="Efficiency Tips">
      <ul style={S.ul}>
        <li style={S.li}>Add all your industry alts with <strong>Add Character</strong> so their blueprints, assets and jobs count.</li>
        <li style={S.li}>Idle slots are lost ISK: turn on <strong>Job notifications</strong>.</li>
        <li style={S.li}>For T2 manufacturing, buy materials in Jita even if you sell elsewhere. They are almost always cheapest there.</li>
        <li style={S.li}>Changed structure, rigs or courier? Update <strong>⚙ One-Time Setup</strong>, or every profit figure will be off.</li>
      </ul>
    </Section>

  </div>
);

export default HelpTab;
