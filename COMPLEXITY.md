# DropDine operation costs

Expected costs for the indexed access paths. N is the size of the relevant table or collection, K the page size, L returned lines, C cart items (at most 50), D active drivers, M candidate matches, R owned restaurants, B serialized bytes and S recipient sockets. Space includes response data and temporary work, excluding durable records unless specified. Network latency is excluded. Separate common middleware costs apply to each API call.

| Operation | Time | Space | Storage and access path |
|---|---|---|---|
| Sliding window on every API call | O(log W + E) | O(W) per IP | Redis sorted set and atomic Lua, W ≤ 240 entries, E expired, 60s TTL |
| JWT and permission gate | O(log N) plus O(1) permission lookup | O(1) | PostgreSQL user PK, user_roles PK, permissions composite PK, JS Map and Set |
| Partner submission, review and activation | O(log N) per indexed mutation plus email service latency or password hashing | O(1) bounded form and token | PostgreSQL partial unique email and invite digest indexes, transactional role assignment, SMTP |
| Partner application queue | O(log N + K) indexed scan for K open applications | O(K) | PostgreSQL status and descending id index |
| Provider settings and token exchange | O(1) config, O(log N) account lookup plus token validation | O(1) with bounded tokens | Firebase Admin verification and PostgreSQL unique external_id, email and phone keys |
| Signup, login | O(log N + H) | O(H memory cost) | PostgreSQL unique email B-tree and fixed-parameter scrypt H |
| Refresh, logout | O(log N) | O(1) per token | Identity check and Redis SET NX with seven-day TTL |
| Listing or menu cache hit | O(1 + B) | O(B) | Redis generation and string GET, 120s TTL |
| Restaurant feed miss | O(log N + K) for unfiltered approved range | O(K + B) | MongoDB status and _id index, exclusive _id cursor, one lookahead |
| Keyword, rating, cuisine, nearby filters | O(log N + M log K) typical candidate scan with top-K sort, up to full scan plus sort | O(M + B) upper bound for candidates | MongoDB compound text, status/cuisine/rating, 2dsphere and residual filters. Selectivity and query planner determine cost. |
| Menu detail, owner menu read | O(log N + L + B) | O(L + B) | MongoDB restaurant PK, restaurant indexes on menu_items, menu_categories and reviews, concurrent reads |
| Owner list, profile create/update/delete | O(log N + R) list, O(log N + B) write | O(R + B) list, O(B) write | MongoDB owner and _id, soft deletion, cache generation INCR |
| Menu mutation | O(log N + L + B) plus text reindex | O(L + B) | MongoDB owner predicate and item PK, one menu read to rebuild search keywords |
| Cache invalidation | O(1) | O(1) new version | Redis INCR, old versions expire after 120s |
| Cart field mutation | O(1) Redis plus O(log N) item check | O(C) persisted | Hash HSET/HDEL, 24h TTL, single-store guard. Returning the updated cart adds the next row. |
| Cart read | O(C log N + B) | O(C + B) | Redis HGETALL and MongoDB batched _id $in |
| Checkout | O(C log N + B) | O(C + B) | Cart read, MongoDB restaurant check, Redis lock, PostgreSQL indexed inserts via JSON recordset, unique order number |
| History and assignment pages | O(log N + K log N + L) typical single principal | O(K + L) | PostgreSQL (user_id or partner, created_at DESC, id DESC), order_items and payments keys, one MongoDB $in |
| Owner queue | O(R log N + M log K + L) candidate-dependent | O(R + K + L) plus planner work | MongoDB distinct store IDs, PostgreSQL restaurant/time and restaurant/status indexes. Multi-store merge may sort candidates. |
| Kitchen and delivery transitions | O(log N) plus event cost | O(1) | PostgreSQL conditional update by PK and status with payment update where applicable |
| Review | O(log N + B) | O(B) | PostgreSQL order PK with customer/delivery predicates, MongoDB unique review by order ID |
| Online/offline, GPS and stale cleanup | O((1 + E) log D + log N) | O(E + 1) | Redis GEOADD/ZREM, timestamp set, up to 100 stale removals, 90s ping TTL, 120s set expiry, SQL partner/status |
| Driver assignment | O(log D + M log M + A log N + A²) | O(M + A) | Redis GEOSEARCH ascending radius candidates, MGET and SQL candidate ordering by array position, A ≤ 100, partial unique active-job index. Spatial cells can add candidates. |
| Publish and relay | O(log N + P + S) | O(S) socket references, bounded event size | MongoDB owner PK lookup, Redis Pub/Sub to P subscribed processes, WebSocket maps. Status triggers history fetch per connected client. |
| Admin overview | O(U + Rall + N) typical scan and aggregation | O(U + Rall + 100) | PostgreSQL users/roles join, all orders grouped by status, latest 100 audit PKs, MongoDB active catalog |
| Admin user or restaurant change | O(log N) plus revocation fanout | O(1) plus sockets | PostgreSQL role/version update or MongoDB PK update, audit insert, Redis invalidation |
| Initial seed | O(N log N + B) index construction | O(N + B) | SQL schema and batched inserts, MongoDB index creation and bulk upserts, Redis version bump |

Keyset pagination removes work proportional to the skipped page count. Filters, result serialization, fanout and aggregation still cost work. Queries are batched across each page or cart. These estimates are not load-test measurements.
