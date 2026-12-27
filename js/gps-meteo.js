(function() {
    const FUNNEL_BASE = "https://homeassistant-1.tail5dcb8b.ts.net";
    const TRACCAR_SERVER_URL = FUNNEL_BASE + ":8443";
    const TRACCAR_PLAY_URL = "https://play.google.com/store/apps/details?id=org.traccar.client";

    let liveGpsWatchId = null;
    let liveGpsPollTimer = null;
    let lastLivePushAt = 0;
    let trackTeamsTimer = null;
    let trackTeamsActive = false;
    let coordPickerActive = false;
    let coordPickerMarker = null;
    const remoteOperatorMarkers = {};

    function getApp() {
        return window.SITAC_APP || {};
    }

    function getCloud() {
        return window.SITAC_CLOUD || {};
    }

    function escapeHtml(str) {
        if (typeof getApp().escapeHtml === "function") {
            return getApp().escapeHtml(str);
        }
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function getBaseAppUrl() {
        if (window.location.href && window.location.href.indexOf("http") === 0) {
            return window.location.href.split("?")[0].split("#")[0];
        }
        return "./mappa.html";
    }

    function hasEventGpsAccess() {
        const app = getApp();
        if (typeof app.canViewProtectedEventData === "function") {
            return app.canViewProtectedEventData();
        }
        return true;
    }

    function getCurrentEventCode() {
        const app = getApp();
        const selectEl = document.getElementById("event-select");
        const evId = (typeof app.getCurrentEventId === "function" ? app.getCurrentEventId() : "") ||
            (selectEl ? selectEl.value : "");
        return String(evId || "").trim();
    }

    function setMeteoExpanded(expanded) {
        const widget = document.getElementById("meteo-widget");
        const logoBtn = document.getElementById("btn-meteo-logo-toggle");
        const panel = document.getElementById("meteo-panel");
        if (!widget || !panel) return;
        const isExpanded = Boolean(expanded);
        widget.classList.toggle("collapsed", !isExpanded);
        if (logoBtn) logoBtn.style.display = isExpanded ? "none" : "flex";
        panel.style.display = isExpanded ? "block" : "none";
    }

    function aggiornaGpsMarker(lat, lng, acc) {
        const app = getApp();
        const latStr = Number(lat).toFixed(6);
        const lngStr = Number(lng).toFixed(6);
        if (typeof app.setGpsCoords === "function") {
            app.setGpsCoords(latStr, lngStr, true);
        }

        const accTxt = acc ? " (+/- " + Math.round(acc) + " m)" : "";
        const statusEl = document.getElementById("gps-status");
        if (statusEl) {
            statusEl.innerHTML = "Posizione GPS: <b>" + latStr + ", " + lngStr + "</b>" + accTxt;
        }

        const map = typeof app.getMap === "function" ? app.getMap() : null;
        if (map && typeof L !== "undefined" && hasEventGpsAccess()) {
            let gpsMarker = typeof app.getGpsMarker === "function" ? app.getGpsMarker() : null;
            if (!gpsMarker) {
                gpsMarker = L.circleMarker([parseFloat(latStr), parseFloat(lngStr)], {
                    radius: 8,
                    color: "#ffffff",
                    weight: 2,
                    fillColor: "#16a34a",
                    fillOpacity: 0.95
                }).addTo(map).bindTooltip("La mia posizione GPS", { direction: "top" });
                if (typeof app.setGpsMarker === "function") {
                    app.setGpsMarker(gpsMarker);
                }
            } else {
                gpsMarker.setLatLng([parseFloat(latStr), parseFloat(lngStr)]);
            }
        }
    }

    function clearRemoteMarkers(map) {
        Object.keys(remoteOperatorMarkers).forEach(function(k) {
            if (map) map.removeLayer(remoteOperatorMarkers[k]);
            delete remoteOperatorMarkers[k];
        });
    }

    function aggiornaSquadreDaProxy() {
        const app = getApp();
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        if (!map || typeof L === "undefined") return;

        const sumEl = document.getElementById("live-gps-summary");
        if (!hasEventGpsAccess()) {
            clearRemoteMarkers(map);
            if (sumEl) {
                sumEl.innerHTML = "<span style='color:#b45309;'>GPS protetto: sblocca l'evento con password.</span>";
            }
            return;
        }

        const evId = getCurrentEventCode();
        if (!evId) {
            if (sumEl) sumEl.textContent = "Selezioni prima un evento.";
            return;
        }

        const url = FUNNEL_BASE + "/eventi/eventi/" + encodeURIComponent(evId) + "/positions";
        fetch(url, { cache: "no-store", mode: "cors" })
            .then(function(r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
                return r.json();
            })
            .then(function(positions) {
                const list = Array.isArray(positions) ? positions : [];
                const activeKeys = {};

                list.forEach(function(p) {
                    const lat = Number(p.latitude);
                    const lng = Number(p.longitude);
                    if (isNaN(lat) || isNaN(lng)) return;
                    const key = String(p.deviceId || p.deviceName || "");
                    if (!key) return;
                    activeKeys[key] = true;
                    const label = p.deviceName || ("ID " + key);
                    const popupHtml = "<b>Squadra:</b> " + escapeHtml(label) + "<br>" + lat.toFixed(6) + ", " + lng.toFixed(6);

                    if (!remoteOperatorMarkers[key]) {
                        remoteOperatorMarkers[key] = L.circleMarker([lat, lng], {
                            radius: 8,
                            color: "#ffffff",
                            weight: 2,
                            fillColor: "#7c3aed",
                            fillOpacity: 0.95
                        }).addTo(map).bindTooltip(label, { direction: "top" }).bindPopup(popupHtml);
                    } else {
                        remoteOperatorMarkers[key].setLatLng([lat, lng]).bindPopup(popupHtml);
                    }
                });

                Object.keys(remoteOperatorMarkers).forEach(function(k) {
                    if (!activeKeys[k]) {
                        map.removeLayer(remoteOperatorMarkers[k]);
                        delete remoteOperatorMarkers[k];
                    }
                });

                if (sumEl) {
                    sumEl.innerHTML = list.length
                        ? "Squadre sull'evento (<b>" + list.length + "</b>): " + list.map(function(p) {
                            return escapeHtml(p.deviceName || ("ID " + p.deviceId));
                        }).join(", ")
                        : "Squadre sull'evento: nessuna rilevata.";
                }
            })
            .catch(function() {
                if (sumEl) sumEl.textContent = "Errore lettura squadre dall'evento.";
            });
    }

    function tracciaSquadreEvento() {
        const app = getApp();
        if (!hasEventGpsAccess()) {
            if (typeof app.promptUnlockCurrentEvent === "function" && !app.promptUnlockCurrentEvent()) return;
        }
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        const btn = document.getElementById("btn-gps-locate");

        if (trackTeamsActive) {
            trackTeamsActive = false;
            if (trackTeamsTimer) {
                clearInterval(trackTeamsTimer);
                trackTeamsTimer = null;
            }
            clearRemoteMarkers(map);
            if (btn) {
                btn.textContent = "Traccia Squadre";
                btn.style.background = "#0369a1";
            }
            if (typeof app.registraLog === "function") {
                app.registraLog("Tracciamento squadre fermato.");
            }
            return;
        }

        trackTeamsActive = true;
        if (btn) {
            btn.textContent = "Ferma Squadre";
            btn.style.background = "#b91c1c";
        }
        aggiornaSquadreDaProxy();
        trackTeamsTimer = setInterval(aggiornaSquadreDaProxy, 10000);
        if (typeof app.registraLog === "function") {
            app.registraLog("Tracciamento squadre avviato per evento " + (getCurrentEventCode() || "-"));
        }
    }

    function aggiungiSquadraEvento() {
        const app = getApp();
        if (!hasEventGpsAccess()) {
            if (typeof app.promptUnlockCurrentEvent === "function" && !app.promptUnlockCurrentEvent()) return;
        }
        const evId = getCurrentEventCode() || "EVENTO";
        const siglaRaw = prompt("Sigla squadra (es. SQ1, SQ2):", "SQ1");
        if (siglaRaw === null) return;
        const sigla = (siglaRaw.trim() || "SQ1").toUpperCase();
        const deviceId = evId + "-" + sigla;
        const testo = [
            "App Traccar Client: " + TRACCAR_PLAY_URL,
            "URL server: " + TRACCAR_SERVER_URL,
            "ID dispositivo: " + deviceId
        ].join("\n");

        const box = document.getElementById("gps-link-box");
        if (box) {
            box.style.display = "block";
            box.innerHTML =
                "<b>Configurazione squadra (" + escapeHtml(deviceId) + "):</b><br>" +
                "App: <a href='" + TRACCAR_PLAY_URL + "' target='_blank' rel='noopener'>Scarica Traccar Client</a><br>" +
                "Server: <b>" + escapeHtml(TRACCAR_SERVER_URL) + "</b><br>" +
                "ID dispositivo: <b>" + escapeHtml(deviceId) + "</b>";
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(testo).catch(function() {});
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Copiati dati squadra " + deviceId);
        }
    }

    function trovaCoordinateMappa() {
        const app = getApp();
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        const btn = document.getElementById("btn-gps-share");
        const box = document.getElementById("gps-link-box");
        if (!map || typeof L === "undefined") return;

        if (coordPickerActive) {
            coordPickerActive = false;
            map.getContainer().style.cursor = "";
            if (btn) btn.style.background = "#15803d";
            return;
        }

        coordPickerActive = true;
        map.getContainer().style.cursor = "crosshair";
        if (btn) btn.style.background = "#ca8a04";
        if (box) {
            box.style.display = "block";
            box.innerHTML = "Clicchi sul punto della mappa per ricavare le coordinate.";
        }
    }

    function handleMapCoordPick(latlng) {
        if (!coordPickerActive || !latlng) return;
        const app = getApp();
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        const btn = document.getElementById("btn-gps-share");
        const box = document.getElementById("gps-link-box");

        coordPickerActive = false;
        if (map) {
            map.getContainer().style.cursor = "";
            if (coordPickerMarker) {
                map.removeLayer(coordPickerMarker);
            }
        }
        if (btn) btn.style.background = "#15803d";

        const lat = Number(latlng.lat).toFixed(6);
        const lng = Number(latlng.lng).toFixed(6);
        const coordsTxt = lat + ", " + lng;

        if (map && typeof L !== "undefined") {
            coordPickerMarker = L.circleMarker([latlng.lat, latlng.lng], {
                radius: 8,
                color: "#ffffff",
                weight: 2,
                fillColor: "#dc2626",
                fillOpacity: 0.95
            }).addTo(map).bindPopup("Coordinate: <b>" + coordsTxt + "</b>").openPopup();
        }

        if (box) {
            box.style.display = "block";
            box.innerHTML = "<b>Coordinate copiate:</b> " + escapeHtml(coordsTxt);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(coordsTxt).catch(function() {});
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Coordinate copiate da mappa: " + coordsTxt);
        }
    }

    function copiaLinkInvitoEvento() {
        const app = getApp();
        const evId = getCurrentEventCode();
        const url = evId ? (getBaseAppUrl() + "?event=" + encodeURIComponent(evId)) : getBaseAppUrl();
        const box = document.getElementById("gps-link-box");
        if (box) {
            box.style.display = "block";
            box.innerHTML = "<b>Link invito evento" + (evId ? " (" + escapeHtml(evId) + ")" : "") + ":</b><br>" + escapeHtml(url);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).catch(function() {});
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Copiato link invito evento" + (evId ? " " + evId : ""));
        }
    }

    function inviaPosizioneLiveCloud(lat, lng, acc) {
        if (!hasEventGpsAccess()) return;
        const now = Date.now();
        if (now - lastLivePushAt < 8000) return;
        lastLivePushAt = now;
        const app = getApp();
        const cloud = getCloud();
        const evId = (typeof app.getCurrentEventId === "function" ? app.getCurrentEventId() : "") || "LIVE_TRACK";
        const me = typeof cloud.getCurrentUserPayload === "function"
            ? cloud.getCurrentUserPayload()
            : { name: "Operatore", role: "GPS Live" };
        const label = (me.name || "Operatore") + (me.role ? " (" + me.role + ")" : "");
        const ora = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        const accTxt = acc ? Math.round(acc) + "m" : "n/d";
        const noteLive = "GPS_LIVE|" + label + "|" + Number(lat).toFixed(6) + "|" + Number(lng).toFixed(6) + "|" + accTxt + "|" + ora;
        const scriptUrl = cloud.SCRIPT_URL;
        if (!scriptUrl) return;

        fetch(scriptUrl, {
            method: "POST",
            mode: "no-cors",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action: "add_entry",
                event_id: evId,
                note: noteLive,
                role: me.role || "GPS Live",
                user: me
            })
        }).catch(function() {});
    }

    function aggiornaMarkerOperatoriRemoti() {
        const app = getApp();
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        if (!map || typeof L === "undefined") return;

        if (!hasEventGpsAccess()) {
            clearRemoteMarkers(map);
            const sumEl = document.getElementById("live-gps-summary");
            if (sumEl) {
                sumEl.innerHTML = "<span style='color:#b45309;'>GPS protetto: sblocca l'evento con password per vedere le posizioni.</span>";
            }
            return;
        }

        if (trackTeamsActive) {
            aggiornaSquadreDaProxy();
        }
    }

    function toggleGpsLive() {
        const app = getApp();
        if (!hasEventGpsAccess()) {
            if (typeof app.promptUnlockCurrentEvent === "function" && !app.promptUnlockCurrentEvent()) return;
        }
        const cloud = getCloud();
        const btn = document.getElementById("btn-gps-live-toggle");

        if (liveGpsWatchId !== null) {
            if (navigator.geolocation && navigator.geolocation.clearWatch) {
                navigator.geolocation.clearWatch(liveGpsWatchId);
            }
            liveGpsWatchId = null;
            if (liveGpsPollTimer) {
                clearInterval(liveGpsPollTimer);
                liveGpsPollTimer = null;
            }
            if (btn) {
                btn.textContent = "Avvia GPS Live";
                btn.style.background = "#0f766e";
            }
            if (typeof app.registraLog === "function") {
                app.registraLog("Tracciamento GPS live fermato.");
            }
            return;
        }

        if (!navigator.geolocation) {
            alert("Geolocalizzazione non supportata dal browser.");
            return;
        }

        if (btn) {
            btn.textContent = "Ferma GPS Live";
            btn.style.background = "#b91c1c";
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Avviato tracciamento GPS live verso sala operativa.");
        }

        liveGpsWatchId = navigator.geolocation.watchPosition(
            function(pos) {
                aggiornaGpsMarker(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
                inviaPosizioneLiveCloud(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
            },
            function(err) {
                if (typeof app.registraLog === "function") {
                    app.registraLog("Avviso GPS live: " + (err && err.message ? err.message : "errore"));
                }
            },
            { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
        );

        aggiornaMarkerOperatoriRemoti();
        liveGpsPollTimer = setInterval(function() {
            const evId = typeof app.getCurrentEventId === "function" ? app.getCurrentEventId() : "";
            if (typeof cloud.syncFromCloud === "function") {
                cloud.syncFromCloud(evId, false).then(aggiornaMarkerOperatoriRemoti).catch(function() {});
            }
        }, 12000);
    }

    function applicaPosizioneCondivisaDaUrl() {
        try {
            const app = getApp();
            const map = typeof app.getMap === "function" ? app.getMap() : null;
            const params = new URLSearchParams(window.location.search || "");
            const evParam = params.get("event");
            if (evParam && typeof app.setInitialEventId === "function") {
                app.setInitialEventId(evParam);
            }
            const gpsParam = params.get("gps");
            if (!gpsParam) return;
            const parts = gpsParam.split(",");
            if (parts.length !== 2) return;
            const lat = parseFloat(parts[0]);
            const lng = parseFloat(parts[1]);
            if (isNaN(lat) || isNaN(lng)) return;
            const who = params.get("who") || "Operatore condiviso";
            const latStr = lat.toFixed(6);
            const lngStr = lng.toFixed(6);
            if (typeof app.setGpsCoords === "function") {
                app.setGpsCoords(latStr, lngStr, false);
            }

            if (map && typeof L !== "undefined" && hasEventGpsAccess()) {
                map.setView([lat, lng], 15);
                const sharedGpsMarker = L.circleMarker([lat, lng], {
                    radius: 9,
                    color: "#ffffff",
                    weight: 2,
                    fillColor: "#dc2626",
                    fillOpacity: 0.95
                }).addTo(map).bindPopup("<b>Posizione condivisa:</b> " + escapeHtml(who) + "<br>" + lat.toFixed(6) + ", " + lng.toFixed(6)).openPopup();
                if (typeof app.setSharedGpsMarker === "function") {
                    app.setSharedGpsMarker(sharedGpsMarker);
                }
            }
            const statusEl = document.getElementById("gps-status");
            if (statusEl) {
                statusEl.innerHTML = "Ricevuta GPS <b>" + escapeHtml(who) + "</b>: <b>" + latStr + ", " + lngStr + "</b>";
            }
            if (typeof app.registraLog === "function") {
                app.registraLog("Caricata posizione condivisa da " + who + " (" + latStr + ", " + lngStr + ")");
            }
        } catch (e) {}
    }

    function aggiornaMeteoVento() {
        const app = getApp();
        const map = typeof app.getMap === "function" ? app.getMap() : null;
        let lat = app.getCurrentLat();
        let lng = app.getCurrentLng();

        if (map) {
            const c = map.getCenter();
            lat = c.lat.toFixed(5);
            lng = c.lng.toFixed(5);
            if (typeof app.setGpsCoords === "function") {
                app.setGpsCoords(lat, lng, app.getHasGpsFix());
            }
        }

        const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat +
            "&longitude=" + lng +
            "&current=temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m" +
            "&hourly=temperature_2m,precipitation,wind_speed_10m,wind_direction_10m" +
            "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,sunrise,sunset" +
            "&timezone=auto&forecast_days=3";

        const infoEl = document.getElementById("meteo-info");
        const curCol = document.getElementById("meteo-current-col");
        const futCol = document.getElementById("meteo-future-col");
        if (infoEl) infoEl.textContent = "Lettura meteo, effemeridi e previsioni in corso...";

        fetch(url)
            .then(function(r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
                return r.json();
            })
            .then(function(d) {
                const cur = d.current || {};
                const s = (cur.wind_speed_10m !== undefined) ? cur.wind_speed_10m : "--";
                const g = (cur.wind_gusts_10m !== undefined) ? cur.wind_gusts_10m : "--";
                const dir = (cur.wind_direction_10m !== undefined) ? cur.wind_direction_10m : "--";
                const temp = (cur.temperature_2m !== undefined) ? cur.temperature_2m : "--";
                const prec = (cur.precipitation !== undefined) ? cur.precipitation : "--";

                const daily = d.daily || {};
                const sunriseRaw = (daily.sunrise && daily.sunrise[0]) ? String(daily.sunrise[0]) : "";
                const sunsetRaw = (daily.sunset && daily.sunset[0]) ? String(daily.sunset[0]) : "";
                const sunriseHm = sunriseRaw.indexOf("T") !== -1 ? sunriseRaw.split("T")[1].slice(0, 5) : (sunriseRaw || "--:--");
                const sunsetHm = sunsetRaw.indexOf("T") !== -1 ? sunsetRaw.split("T")[1].slice(0, 5) : (sunsetRaw || "--:--");

                if (infoEl) {
                    infoEl.innerHTML = "Coord: <b>" + lat + ", " + lng + "</b> (" + new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) + ") &bull; Alba <b>" + escapeHtml(sunriseHm) + "</b> / Tramonto <b>" + escapeHtml(sunsetHm) + "</b>";
                }

                if (curCol) {
                    curCol.innerHTML =
                        '<div class="mw-row"><span>Vento:</span><b>' + s + ' km/h</b></div>' +
                        '<div class="mw-row"><span>Raffiche:</span><b>' + g + ' km/h</b></div>' +
                        '<div class="mw-row"><span>Direzione:</span><b>' + dir + '&deg;</b></div>' +
                        '<div class="mw-row"><span>Temperatura:</span><b>' + temp + ' &deg;C</b></div>' +
                        '<div class="mw-row"><span>Precipitaz.:</span><b>' + prec + ' mm</b></div>' +
                        '<div class="mw-row"><span>Effemeridi:</span><b>' + escapeHtml(sunriseHm) + ' / ' + escapeHtml(sunsetHm) + '</b></div>';
                }

                let futureHtml = '<div style="font-weight:bold; color:#93c5fd; margin-bottom:2px;">Prossime ore:</div>';
                const hTimes = (d.hourly && d.hourly.time) ? d.hourly.time : [];
                const nowIso = cur.time || "";
                let startIdx = 0;
                if (nowIso && hTimes.length) {
                    const foundIdx = hTimes.findIndex(function(t) { return t >= nowIso; });
                    if (foundIdx >= 0) startIdx = foundIdx;
                }
                const step = 3;
                let shownHours = 0;
                for (let i = startIdx; i < hTimes.length && shownHours < 4; i += step) {
                    const hh = String(hTimes[i]).slice(11, 16);
                    const ht = (d.hourly.temperature_2m && d.hourly.temperature_2m[i] !== undefined) ? d.hourly.temperature_2m[i] : "--";
                    const hp = (d.hourly.precipitation && d.hourly.precipitation[i] !== undefined) ? d.hourly.precipitation[i] : "--";
                    const hw = (d.hourly.wind_speed_10m && d.hourly.wind_speed_10m[i] !== undefined) ? d.hourly.wind_speed_10m[i] : "--";
                    futureHtml += '<div class="mw-fc-item"><b>' + escapeHtml(hh) + '</b>: ' + ht + '&deg;C | ' + hw + ' km/h | ' + hp + ' mm</div>';
                    shownHours++;
                }

                const dTimes = (daily.time) ? daily.time : [];
                if (dTimes.length > 0) {
                    futureHtml += '<div style="font-weight:bold; color:#93c5fd; margin-top:4px; margin-bottom:2px;">Prossimi giorni:</div>';
                    for (let j = 0; j < Math.min(3, dTimes.length); j++) {
                        const dayLbl = String(dTimes[j]).slice(5);
                        const tMax = (daily.temperature_2m_max && daily.temperature_2m_max[j] !== undefined) ? daily.temperature_2m_max[j] : "--";
                        const tMin = (daily.temperature_2m_min && daily.temperature_2m_min[j] !== undefined) ? daily.temperature_2m_min[j] : "--";
                        const pSum = (daily.precipitation_sum && daily.precipitation_sum[j] !== undefined) ? daily.precipitation_sum[j] : "--";
                        const wMax = (daily.wind_speed_10m_max && daily.wind_speed_10m_max[j] !== undefined) ? daily.wind_speed_10m_max[j] : "--";
                        futureHtml += '<div class="mw-fc-item"><b>' + escapeHtml(dayLbl) + '</b>: ' + tMin + '&deg;/&nbsp;' + tMax + '&deg;C &bull; ' + pSum + ' mm &bull; max ' + wMax + ' km/h</div>';
                    }
                }

                if (futCol) futCol.innerHTML = futureHtml;
                if (typeof app.registraLog === "function") {
                    app.registraLog("Meteo (" + lat + ", " + lng + "): " + temp + " C, alba " + sunriseHm + ", tramonto " + sunsetHm);
                }
            })
            .catch(function() {
                if (infoEl) infoEl.textContent = "Errore lettura meteo.";
            });
    }

    function bindMeteoUi() {
        const logoBtn = document.getElementById("btn-meteo-logo-toggle");
        if (logoBtn && !logoBtn.dataset.bound) {
            logoBtn.dataset.bound = "1";
            logoBtn.addEventListener("click", function() {
                setMeteoExpanded(true);
                aggiornaMeteoVento();
            });
        }
        const reduceBtn = document.getElementById("btn-toggle-meteo");
        if (reduceBtn && !reduceBtn.dataset.bound) {
            reduceBtn.dataset.bound = "1";
            reduceBtn.addEventListener("click", function() {
                setMeteoExpanded(false);
            });
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bindMeteoUi);
    } else {
        bindMeteoUi();
    }

    window.SITAC_GPS_METEO = {
        setMeteoExpanded: setMeteoExpanded,
        aggiornaGpsMarker: aggiornaGpsMarker,
        richiediGps: tracciaSquadreEvento,
        tracciaSquadreEvento: tracciaSquadreEvento,
        aggiungiSquadraEvento: aggiungiSquadraEvento,
        trovaCoordinateMappa: trovaCoordinateMappa,
        handleMapCoordPick: handleMapCoordPick,
        isCoordPickingActive: function() { return coordPickerActive; },
        condividiPosizioneGps: trovaCoordinateMappa,
        copiaLinkInvitoEvento: copiaLinkInvitoEvento,
        inviaPosizioneLiveCloud: inviaPosizioneLiveCloud,
        aggiornaMarkerOperatoriRemoti: aggiornaMarkerOperatoriRemoti,
        toggleGpsLive: toggleGpsLive,
        applicaPosizioneCondivisaDaUrl: applicaPosizioneCondivisaDaUrl,
        aggiornaMeteoVento: aggiornaMeteoVento
    };
})();