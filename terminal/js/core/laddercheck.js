/* The ladder's two invariants, in one place.
   They were four loops inside the book panel, which meant the panel both produced the ladder and
   judged it, and the smoke test had nothing to check against except the panel's own opinion. Moving
   them here gives the panel and the smoke test one implementation: the panel draws the mark, the
   smoke test reads the rendered rows and asserts the same rule against what a reader can actually
   see. A check that lives only in the code that draws the thing cannot catch a drawing bug.

   ORDER: asks must ascend away from the open and bids must descend, in the order the venue returns
   them. CUM: notional accumulates away from the mid, so it must never fall on that walk. One
   failure alone tells you which bug you have; both failing tells you it is accumulating over the
   wrong sequence. */
export function checkLadder(asks, bids, askCum, bidCum) {
  const breaks = [];
  for (let i = 1; i < asks.length; i++) {
    if (!(asks[i].px > asks[i - 1].px)) {
      breaks.push('ask price not ascending at row ' + (i + 1) + ' (' + asks[i - 1].px + ' then ' + asks[i].px + ')');
    }
  }
  for (let i = 1; i < bids.length; i++) {
    if (!(bids[i].px < bids[i - 1].px)) {
      breaks.push('bid price not descending at row ' + (i + 1) + ' (' + bids[i - 1].px + ' then ' + bids[i].px + ')');
    }
  }
  for (let i = 1; i < askCum.length; i++) {
    if (askCum[i] < askCum[i - 1] - 0.005) {
      breaks.push('ask CUM fell at row ' + (i + 1) + ' (' + askCum[i - 1] + ' then ' + askCum[i] + ')');
    }
  }
  for (let i = 1; i < bidCum.length; i++) {
    if (bidCum[i] < bidCum[i - 1] - 0.005) {
      breaks.push('bid CUM fell at row ' + (i + 1) + ' (' + bidCum[i - 1] + ' then ' + bidCum[i] + ')');
    }
  }
  return breaks;
}

/* The same two rules, applied to what is on the screen rather than to what was fetched.
   THE RENDERED ORDER IS NOT THE DATA ORDER, and this check had to be corrected for it: the panel
   draws the deepest ask at the TOP and the best ask just above the mid, because that is how a ladder
   reads. So both columns DESCEND down the DOM, and CUM runs the other way on each side - largest at
   the top of the asks (deepest, accumulated furthest from the mid) and largest at the BOTTOM of the
   bids. A check written the intuitive way fails on a correct ladder, which is precisely what
   happened the first time this ran: the check was wrong, not the ladder. */
export function checkRenderedLadder(askRows, bidRows) {
  const num = s => Number(String(s).replace(/[^0-9.\-]/g, ''));
  /* The CUM column is printed compacted - "$43.7K" - so two rows a few dollars apart read the same,
     and a strict comparison calls a correct ladder broken. The tolerance is one unit of whatever
     the column was printed in: a K column can only be judged to the nearest hundred, an M column to
     the nearest hundred thousand. This is the second time this check has been wrong rather than the
     ladder; the lesson is that an assertion has to be written against the precision the reader sees,
     not the precision the data has. */
  const unit = s => {
    const t = String(s);
    if (t.indexOf('M') >= 0) return 100000;
    if (t.indexOf('K') >= 0) return 100;
    return 1;
  };
  const breaks = [];
  for (let i = 1; i < askRows.length; i++) {
    if (!(num(askRows[i].px) < num(askRows[i - 1].px))) breaks.push('rendered ask price should fall down the column at row ' + (i + 1));
    const tol = Math.max(unit(askRows[i].cum), unit(askRows[i - 1].cum));
    if (num(askRows[i].cum) > num(askRows[i - 1].cum) + tol) breaks.push('rendered ask CUM rose down the column at row ' + (i + 1));
  }
  for (let i = 1; i < bidRows.length; i++) {
    if (!(num(bidRows[i].px) < num(bidRows[i - 1].px))) breaks.push('rendered bid price should fall down the column at row ' + (i + 1));
    const tol = Math.max(unit(bidRows[i].cum), unit(bidRows[i - 1].cum));
    if (num(bidRows[i].cum) < num(bidRows[i - 1].cum) - tol) breaks.push('rendered bid CUM fell down the column at row ' + (i + 1));
  }
  return breaks;
}
