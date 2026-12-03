function renderCloudCollaboration(eventId) {
        const app = getApp();
        const isEditable = typeof app.getIsEditable === "function" ? app.getIsEditable() : false;
        const unlockedMap = typeof app.getUnlockedEventIds === "function" ? app.getUnlockedEventIds() : {};
        const hasEventPasswordUnlock = Boolean(eventId && unlockedMap[eventId]);
        const box = document.getElementById("cloud-collab-box");
        const emptyEl = document.getElementById("cloud-collab-empty");
        const entriesBox = document.getElementById("cloud-entries-list");
        const historyBox = document.getElementById("cloud-history-list");
        if (!box || !entriesBox) return;

        if (!eventId) {
            box.style.display = "none";
            if (emptyEl) {
                emptyEl.style.display = "block";
                emptyEl.textContent = "Selezioni un evento e inserisca la password per vedere le note.";
            }
            return;
        }
        if (!hasEventPasswordUnlock) {
            box.style.display = "none";
            if (emptyEl) {
                emptyEl.style.display = "block";
                emptyEl.innerHTML = "<span style='color:#b45309;font-weight:bold;'>Note visibili solo dopo aver sbloccato l'evento con password.</span>";
            }
            return;
        }

        box.style.display = "block";
        if (emptyEl) emptyEl.style.display = "none";

        const evRow = (cloudState.events || []).find(function(e) { return e.event_id === eventId; });
        const evEntries = (cloudState.entries || []).filter(function(en) {
            return en.event_id === eventId && String(en.note || "").indexOf("GPS_LIVE|") !== 0;
        });
        const evHistory = (cloudState.history || []).filter(function(h) { return h.event_id === eventId; });

        if (evEntries.length === 0) {
            entriesBox.innerHTML = "<div class='event-meta'>Nessun intervento registrato.</div>";
        } else {
            entriesBox.innerHTML = evEntries.map(function(en) {
                const safeEntryId = String(en.entry_id || "").replace(/'/g, "\\'");
                const editBtn = isEditable
                    ? ' <button type="button" class="small-btn" style="padding:1px 5px;font-size:10px;background:#475569;color:#fff;" onclick="window._sitacEditCloudEntry(\'' + safeEntryId + '\')">Modifica</button>'
                    : '';
                return '<div class="cloud-entry-card">' +
                    '<b>' + escapeHtml(en.author_name || en.author_email || "Operatore") + '</b>: ' +
                    escapeHtml(en.note || "") + editBtn +
                '</div>';
            }).join("");
        }

        if (historyBox) {
            if (evHistory.length === 0) {
                historyBox.innerHTML = "<div class='event-meta'>Nessuna modifica registrata.</div>";
            } else {
                historyBox.innerHTML = evHistory.map(function(h) {
                    const origEntry = evEntries.find(function(e) { return e.entry_id === h.target_id; });
                    const origAuthorEmail = h.target_type === "evento"
                        ? (evRow ? evRow.author_email : "")
                        : (origEntry ? origEntry.author_email : "");
                    const isForeign = origAuthorEmail && h.editor_email && (origAuthorEmail.toLowerCase() !== h.editor_email.toLowerCase());
                    const oldShort = parseCloudSummary(h.old_value).text || "(dati mappa)";
                    const newShort = parseCloudSummary(h.new_value).text || "(dati mappa)";
                    return '<div class="' + (isForeign ? 'cloud-mod-alert' : 'cloud-entry-card') + '">' +
                        '<b>' + escapeHtml(h.editor_name || h.editor_email || "Operatore") + '</b>: ' +
                        '"' + escapeHtml(oldShort) + '" &rarr; "<b>' + escapeHtml(newShort) + '</b>"' +
                    '</div>';
                }).join("");
            }
        }
    }