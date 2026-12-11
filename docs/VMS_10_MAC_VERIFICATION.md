# Verify Hatsoff on a Mac

Use an isolated Compose project so the verification starts with a fresh database and leaves the existing stack and volumes alone. Keep the verification terminal open for its exported settings. Use a new project name for each independent clean run.

## 1. Clean startup

From the repository root, switch to the existing local branch. If it has never been checked out, use `git fetch origin` and `git switch --track origin/feat/VMS-10` first.

```sh
git switch feat/VMS-10
git pull --ff-only origin feat/VMS-10
export COMPOSE_FILE=docker-compose.yml
export COMPOSE_PROJECT_NAME="hatsoff-vms10-verify-$(date +%s)"
export VMS_WEB_PORT=0 VMS_API_PORT=0 VMS_DB_PORT=0 VMS_REDIS_PORT=0 VMS_AWS_PORT=0 VMS_MAIL_PORT=0
./scripts/start-local.sh
docker compose ps -a
docker compose logs --tail=40 migrate seed
curl -fsS "http://$(docker compose port api 3000)/v1/health"
docker buildx version
```

Expect a `Verified` line with the new commit, running API/web/worker, healthy dependencies, and exit code zero for both one-shot services. The health body should include `"status":"ok"`. Use only the app and Mailpit URLs printed by that run. If you use Colima and separate Docker commands target another context, run `docker context ls` and `export DOCKER_CONTEXT=colima` in the same terminal, then retry those commands.

The previous Mac run reached `Verified` on `e678c8c6`. The claimed ports were MySQL 13306, Redis 16379, LocalStack 14566, API 13000, and web 15173. The dynamic port settings above avoid those conflicts before the first attempt. A fresh Compose project does not pick up the earlier `localstack-init` orphan. For a retired project, `docker compose down --remove-orphans` from that project's checkout removes its containers and networks while keeping its volumes. The new script attempts to link or install Buildx and builds each app image once, before starting the services. npm deprecation warnings are dependency maintenance messages.

## 2. Test offline voice

1. Use a current Chrome build that exposes on-device recognition. Open the printed localhost app URL. In macOS **System Settings → Privacy & Security**, allow Chrome camera and microphone access, and approve the localhost prompts in Chrome.
2. Sign in as `host.ravi@hal.example.com` with `Dev@12345`. Open **Pre-registration**, choose **2 visitors**, and choose **Voice mode** under the lead's card. Choose **Visitor name** in **Dictate into**. Select **Start dictation**. If offered, select **Install language pack** and wait for English (India) to finish downloading.
3. Leave the page open. Disconnect Wi-Fi and Ethernet while leaving the local Docker stack running. Select **Start dictation** and speak a test name. Confirm it fills the lead's name. In **Visitor 02**, switch to **Voice mode** and dictate its full name. Switch both cards to **Type mode** and correct the field values. Reconnect after testing. If the browser reports local dictation is unavailable, record this as a device or browser verification blocker.
4. Repeat on **Walk-in registration** with the Reception account. Confirm dictation affects only the selected visitor and field.

## 3. Walk-in, approval reminder and gate

All seed accounts use `Dev@12345`. Open normal tabs directly at the same app’s `/login` for `reception.blr@hal.example.com`, `security.blr@hal.example.com`, and `approver.blr@hal.example.com`.

1. As Reception, add two visitors, select Ravi, and complete the required meeting and visitor fields. Try **Register visit** without evidence and confirm no pass is created.
2. For the lead and companion, select **Open camera → Capture photo**, then **Open ID camera → Capture government ID**. Hold a synthetic ID in frame. Confirm the preview is readable and test **Retake government ID**. The government ID panel should have no file picker.
3. Select **Register visit → Confirm and register**. Confirm the QR is generated and confetti continues for about five seconds. In **Visitor directory**, confirm the booking is near the top and both images can be opened in **View details**.
4. As Security, open **Gate operations**, paste the pass token and select **Review pass**. Confirm check-in is disabled pending approval. Trigger an approval reminder and check for it in Mailpit. As Approver, verify the visit moves to the top and its border continues pulsing beyond the old four-second animation. With macOS Reduce Motion enabled, look for the static highlighted border and pending label instead.
5. Approve the visit. Confirm the card leaves the pending list. As Security, review the pass again, or display the QR on another screen and scan it with the Mac camera. Select **Confirm check-in**. Confirm the host receives the check-in email in Mailpit and the lead appears in **Emergency roll-call**. Check the visitor out and verify the checkout time in **Visitor directory**.
6. Create a second walk-in and reject it. Verify the card leaves pending approvals, the decision appears in **Approvals history**, and Security cannot check the visitor in. Register one normal pre-registered visit to confirm the unchanged pass flow.

## 4. Verify list order

New registrations and employees appear first, with ID tie-breakers when times match. The approval queue sorts by the latest registration or reminder. Entry, checkout, and audit lists use their own event times. Reference lists such as branches and host choices sort alphabetically with a stable tie-breaker.

In DBeaver connect to the MySQL port printed by startup. Run [browse-in-order.sql](../db/browse-in-order.sql) with `hal_vms` selected, then run the generated SQL for the table you want. Tables with creation or event timestamps show newest rows first. Lookup and link tables without a historical timestamp use primary-key order. MySQL only promises order when a query includes `ORDER BY`. Indexes make the known access paths faster. Old rows with no recorded timestamp cannot be sorted by historical insertion time.

## Workflow

```mermaid
flowchart LR
  Start["Clean Compose startup"] --> Voice["Test local dictation"]
  Voice --> Photo["Capture face and ID for each walk-in"]
  Photo --> Block["Verify gate blocks pending visit"]
  Block --> Remind["Trigger reminder and review pulsing card"]
  Remind --> Decide{"Approval decision"}
  Decide -->|Approve| Entry["Check in, notify host, check out"]
  Decide -->|Reject| Denied["Gate refuses entry"]
```

Keep the two pull requests open until the Mac checklist passes on the new commit and the GitHub PR checks pass. The order is #12 into #11, followed by #11 into main.
