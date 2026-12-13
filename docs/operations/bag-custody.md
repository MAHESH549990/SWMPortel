# Bag register and pickup corrections

## Configure an organization

1. Open **Administration → Bag register → Set bag rule**. Confirm the actual colour, type of waste, maximum **net kilograms per bag**, supply arrangement and reorder point with the organization. A capacity in litres cannot be converted reliably without knowing the material. No default colour mapping or capacity is assumed.
2. Choose **Issued from our stock** if the operator supplies bags. Open **Manage → Issue new empty bags** and record a delivery reference. With **Purchased by client**, the portal counts use without maintaining an empty-bag balance.
3. Each active rule applies to one client and category. New measurements in that category require packing. Different colours and capacities can coexist. Use a separate measurement for a different bag type. Disabled rules preserve old labels. With no active rules, a client can still enter unbagged material.
4. Use **Report damage** for unused issued bags. The balance is issued minus packed minus damaged. Stock changes lock the rule and a unique request reference protects retries. Crossing the low-stock boundary creates an administrator inbox notice. The stock panel always shows the current balance.

## Follow a bag

1. In **Client → Daily waste log**, select the approved stream. Enter net weight after subtracting packaging. Select the bag type and enter each bag's measured net weight to three decimals. The total must match. An overweight bag is rejected. A count above the minimum by weight is flagged for review because bulky material may require more space. Use the notes for context. Each entry supports up to 100 bags.
2. Open **Bag register** for the measurement date. Print a single QR label or the current page of up to 100. Place it on the matching bag. Reprinting repeats the same identifier. The QR contains a random identifier. It is not a URL or a login credential. A printed label can be copied. Site personnel should inspect the seal, contents and weight.
3. In **Request a pickup**, select whole bags. The portal totals their weights and reserves them. A cancellation before assignment releases them while keeping the earlier stamps. Unbagged sources retain the manual weight input. A pickup may contain up to 20 daily sources.
4. The assigned driver uses the portal in an HTTPS browser. Choose **Scan QR code** for each bag, or type the printed code. The camera reads locally and stops after a scan, cancellation or hiding the page. If the count, label or weight is wrong, use **Report missing bags or a label issue**. The report leaves the collection open. The administrator receives a notification. Repeated identical notices are deduplicated.
5. The driver submits actual weights, fresh location and private evidence. Review, verified recipient confirmation and facility intake remain separate steps. The receiving operator checks the same label set again. The facility stamp records verification at intake. The MRF ledger records accepted and rejected weight separately. Subsequent mixing, processing and dispatch are recorded by source lot, not as individual bags.
6. Open **View stamps** to see when a bag was packed, reserved, assigned, collected, reviewed, confirmed and checked. Client accounts see their own records and actor roles. Administrators see actor names. This is an operational history, not a certified digital signature.

## Review and correct

An administrator or scoped supervisor can enter a reason and select **Request correction** while the submission is awaiting review or in exception. The driver receives a notice. The server archives the submission, source weights and original private photo reference, invalidates unused pickup codes, and reopens the same assignment. The driver must supply a replacement photo and submit the bag codes, location and weights again. The earlier report is available through **View timeline** with links to the archived photo and GPS copy. Old review requests are rejected when the revision changes. No manual approval bypasses weight, location or photo checks.

The **Daily movement** report uses the measurement date for packed counts and the IST day of successful driver submissions for collection counts. The waiting count is the currently unreserved balance of that day's measurements. Collection counts do not establish client confirmation. Use **Download Excel** for per-client, category and colour totals across all label pages.

## Collection reminders

Enable a **Compliance alerts** rule for uncollected weight or pickup interval. A category-specific rule takes priority over an all-category rule. The sum includes outstanding measured kilograms for that client and category, including older logs. Only completed, accepted and client-confirmed source quantities are deducted. An alert is due when the remaining weight reaches the Form 2 threshold or the oldest outstanding measurement reaches its interval. Calendar intervals clamp to the final valid day of the target month. The scheduler deduplicates using the selected rule, the outstanding source ID and the configured reminder period. Delivery on a sleeping service still requires an external scheduler.

## Deployment and recovery

- Apply `016_bag_custody.sql` and then `017_pickup_corrections.sql` to an isolated schema already through 015. Each creates new tables and leaves historical measurements unbagged. Do not infer labels for old records.
- Check `SHOW CREATE TABLE` for all five new tables against the SQL files. An interrupted create can be retried. An existing incompatible definition needs a reviewed repair. A readiness probe alone cannot prove the indexes or data are correct.
- Run the [acceptance suite](staging-acceptance.md). Verify a camera scan and a physical label print on the organization's devices. Confirm role scopes and that both the archived and current files survive a redeploy and restore.
- Before any approved cutover, capture matching database and private file backups. Pause writes for the change. Avoid rolling back to a writer that does not understand bag reservations or outstanding corrections. Keep writes paused and use a compatible build or restore a consistent pair of backups in isolation. Reconcile new transactions before reopening.
- No provider, DNS or live database changes are made by this guide.
