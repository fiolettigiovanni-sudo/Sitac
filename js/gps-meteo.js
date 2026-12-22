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
        fetch(url, { cache: "no-store" })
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

        map.once("click", function(e) {
            coordPickerActive = false;
            map.getContainer().style.cursor = "";
            if (btn) btn.style.background = "#15803d";

            const lat = e.latlng.lat.toFixed(6);
            const lng = e.latlng.lng.toFixed(6);
            const coordsTxt = lat + ", " + lng;

            if (coordPickerMarker) {
                map.removeLayer(coordPickerMarker);
            }
            coordPickerMarker = L.circleMarker([e.latlng.lat, e.latlng.lng], {
                radius: 8,
                color: "#ffffff",
                weight: 2,
                fillColor: "#dc2626",
                fillOpacity: 0.95
            }).addTo(map).bindPopup("Coordinate: <b>" + coordsTxt + "</b>").openPopup();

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
        });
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
        condividiPosizioneGps: trovaCoordinateMappa,
        copiaLinkInvitoEvento: copiaLinkInvitoEvento,
        inviaPosizioneLiveCloud: inviaPosizioneLiveCloud,
        aggiornaMarkerOperatoriRemoti: aggiornaMarkerOperatoriRemoti,
        toggleGpsLive: aggiungiSquadraEvento,
        applicaPosizioneCondivisaDaUrl: applicaPosizioneCondivisaDaUrl,
        aggiornaMeteoVento: aggiornaMeteoVento
    };
})();
```[cite: 12, 15]

---

### 2. `mappa.html` (completo)
```html
<!DOCTYPE html>
<html lang="it">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>SITAC — Mappe Operative | Mappa Operativa</title>
    <link rel="manifest" href="manifest.json" />
    <meta name="theme-color" content="#14281d" />
    <link rel="icon" type="image/png" href="assets/logo-192.png" />
    <link rel="apple-touch-icon" href="assets/logo-192.png" />
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css" crossorigin="anonymous" />
    <link rel="stylesheet" href="css/mappa.css" />
    <style>
        .sitac-top-status {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 6px 8px;
            margin-bottom: 6px;
            font-size: 11px;
        }
        .sitac-card-box {
            background: #ffffff;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 7px 8px;
            margin-bottom: 6px;
        }
        .sitac-card-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            font-size: 11px;
            font-weight: bold;
            color: #1e293b;
            margin-bottom: 5px;
        }
        .sitac-readonly-hint {
            background: #f8fafc;
            border: 1px dashed #cbd5e1;
            border-radius: 6px;
            padding: 6px 8px;
            margin-bottom: 6px;
            font-size: 11px;
            color: #475569;
        }
    </style>
</head>
<body>

<div id="entry-gate">
    <div class="gate-card">
        <h2>SITAC &bull; MAPPE OPERATIVE</h2>
        <div class="gate-sub">CARTOGRAFIA TATTICA MULTI-SCENARIO &mdash; ARCHIVIO EVENTI ONLINE</div>
        <p>
            La <b>sola lettura</b> è libera per gli eventi di test/prova. Gli <b>eventi reali</b> e le relative posizioni GPS richiedono la password dedicata all'evento oppure la password amministratore.
        </p>
        <div class="gate-field">
            <label for="gate-name">Nome e Cognome / Qualifica (per chi crea o modifica)</label>
            <input type="text" id="gate-name" placeholder="Nome e Cognome...">
        </div>
        <div class="gate-field">
            <label for="gate-email">Email Google (per tracciamento autori e modifiche)</label>
            <input type="text" id="gate-email" placeholder="nome@gmail.com">
        </div>
        <div class="gate-field">
            <label for="gate-role">Ruolo operativo</label>
            <input type="text" id="gate-role" value="DOS / Responsabile" placeholder="DOS / Responsabile / Caposquadra...">
        </div>
        <div class="gate-actions">
            <button type="button" class="gate-btn-primary" id="btn-gate-edit">Entra come Operatore (Crea / Modifica Eventi)</button>
            <button type="button" class="gate-btn-secondary" id="btn-gate-readonly">Entra in Sola Lettura Libera</button>
        </div>
    </div>
</div>

<div id="map"></div>

<!-- BOX SITAC RIDOTTO: SOLO LOGO CLICCABILE VERSO INDEX.HTML -->
<div id="presentation-banner" title="Torna alla pagina iniziale SITAC">
    <a href="index.html" class="sitac-logo-only-link" aria-label="Vai alla Home SITAC">
        <img src="assets/logo-192.png" alt="Logo SITAC" onerror="this.style.display='none'; this.parentElement.textContent='SITAC';">
    </a>
</div>

<!-- BOX METEO RIDOTTO: SOLO LOGO METEO QUANDO RIDOTTO -->
<div id="meteo-widget" class="collapsed" title="Meteo e Vento">
    <button type="button" id="btn-meteo-logo-toggle" class="meteo-logo-btn" aria-label="Apri o riduci Meteo">
        <span class="meteo-logo-icon" aria-hidden="true">&#9729;</span>
        <span class="meteo-logo-txt">METEO</span>
    </button>
    <div id="meteo-panel" style="display:none;">
        <div class="mw-head">
            <span>Meteo, Vento e Evoluzione</span>
            <div style="display:flex; gap:4px; align-items:center;">
                <button type="button" class="mw-btn" id="btn-meteo">Aggiorna</button>
                <button type="button" class="mw-btn-sec" id="btn-toggle-meteo">Riduci</button>
            </div>
        </div>
        <div id="meteo-body">
            <div id="meteo-info" style="color:#cbd5e1;">Nessun dato. Clicchi su "Aggiorna".</div>
            <div class="mw-cols">
                <div class="mw-col-box">
                    <div class="mw-col-title">Attuali</div>
                    <div id="meteo-current-col">
                        <div class="mw-row"><span>Vento:</span><b>--</b></div>
                        <div class="mw-row"><span>Raffiche:</span><b>--</b></div>
                        <div class="mw-row"><span>Direzione:</span><b>--</b></div>
                        <div class="mw-row"><span>Temperatura:</span><b>--</b></div>
                        <div class="mw-row"><span>Precipitazioni:</span><b>--</b></div>
                        <div class="mw-row"><span>Effemeridi:</span><b>-- / --</b></div>
                    </div>
                </div>
                <div class="mw-col-box">
                    <div class="mw-col-title">Evoluzione futura</div>
                    <div id="meteo-future-col">
                        <div style="color:#94a3b8; font-size:10px;">In attesa di aggiornamento...</div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>

<div id="toolbar">
    <div class="toolbar-top-bar">
        <h3 id="toolbar-main-title">SITAC — MAPPE OPERATIVE</h3>
        <button type="button" id="btn-toggle-toolbar" title="Riduci o espandi la barra laterale">Riduci Barra</button>
    </div>

    <div id="toolbar-content">
        <div id="diag-banner" style="display:none;"></div>

        <!-- 1. STATO FISSO IN CIMA -->
        <div class="sitac-top-status" id="top-status-bar">
            <div style="min-width:0; flex:1;">
                <div id="status-lock" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><b>Sola Lettura</b></div>
                <div id="event-lock-badge" style="font-size:10px; color:#64748b; display:none;"></div>
            </div>
            <div style="display:flex; gap:4px; flex-shrink:0;">
                <button type="button" class="small-btn" id="btn-unlock-event" style="background:#d97706; color:#fff; display:none;">Sblocca</button>
                <button type="button" class="small-btn" id="btn-toggle-login-box" style="background:#15803d; color:#fff;">Accedi</button>
                <button type="button" class="small-btn" id="btn-lock" style="background:#64748b; color:#fff; display:none;">Esci</button>
            </div>
        </div>

        <!-- MODULO LOGIN (COMPARE SOLO SE SI CLICCA "ACCEDI") -->
        <div class="sitac-card-box" id="login-area" style="display:none;">
            <input type="text" id="op-name-input" placeholder="Nome / Qualifica operatore...">
            <input type="text" id="op-email-input" placeholder="Email Google (opzionale)...">
            <input type="text" id="op-role-input" value="DOS / Responsabile" placeholder="Ruolo (DOS, Caposquadra...)">
            <div style="display:flex; gap:4px; margin-top:4px;">
                <button type="button" class="small-btn" id="btn-unlock" style="flex:1; background:#15803d; color:#fff;">Attiva Operatore</button>
                <button type="button" class="small-btn" id="btn-cancel-login" style="background:#94a3b8; color:#fff;">Chiudi</button>
            </div>
        </div>

        <!-- 2. SCELTA EVENTO PULITA -->
        <div class="sitac-card-box" id="event-selector-box">
            <div class="sitac-card-head">
                <span>Evento Online</span>
                <div style="display:flex; gap:4px; align-items:center;">
                    <span id="cloud-sync-status" style="font-weight:normal; font-size:10px; color:#64748b;"></span>
                    <button type="button" class="small-btn" id="btn-cloud-sync" style="background:#0369a1; color:#fff; padding:2px 6px;">Aggiorna</button>
                </div>
            </div>

            <div style="display:flex; gap:4px; margin-bottom:4px;">
                <select id="event-folder-filter" style="flex:1; margin:0;">
                    <option value="ALL">Cartella: Tutte</option>
                </select>
            </div>
            <select id="event-select" style="margin-bottom:4px;">
                <option value="">-- Seleziona un evento --</option>
            </select>
            <div id="event-active-info" class="event-meta">Nessun evento caricato.</div>

            <!-- AZIONI RAPIDE OPERATORE SULL'EVENTO -->
            <div id="operator-event-bar" style="display:none; margin-top:6px; padding-top:5px; border-top:1px solid #e2e8f0;">
                <div style="display:flex; gap:4px;">
                    <button type="button" class="small-btn" id="btn-event-new" style="flex:1; background:#0369a1; color:#fff;">+ Nuovo Evento</button>
                    <button type="button" class="small-btn" id="btn-toggle-event-settings" style="background:#475569; color:#fff;">Impostazioni</button>
                </div>
                <button type="button" class="btn-save-prominent" id="btn-quick-save-event">Salva modifiche</button>
            </div>

            <!-- PANNELLO CONFIGURAZIONE EVENTO (COMPARE SOLO SU "+ NUOVO EVENTO" O "IMPOSTAZIONI") -->
            <div class="edit-only-box locked" id="event-edit-controls" style="display:none; margin-top:6px; padding-top:6px; border-top:1px dashed #cbd5e1;">
                <input type="text" id="event-title-input" placeholder="Titolo evento..." style="margin-bottom:4px;">
                <select id="event-type-select" style="margin-bottom:4px;">
                    <option value="">-- Tipo obbligatorio: Reale o Test --</option>
                    <option value="TEST">TEST / PROVA</option>
                    <option value="REAL">EVENTO REALE (con password)</option>
                </select>
                <select id="event-folder-select" style="margin-bottom:4px;">
                    <option value="">-- Seleziona cartella --</option>
                </select>
                <div style="display:flex; gap:4px; margin-bottom:4px;">
                    <input type="text" id="new-folder-input" placeholder="Nuova cartella..." style="flex:1; margin:0;">
                    <button type="button" class="small-btn" id="btn-create-folder" style="background:#0369a1; color:#fff;">+ Cartella</button>
                </div>
                <input type="password" id="event-pwd-input" placeholder="Password evento..." style="margin-bottom:4px;">
                <button type="button" class="btn-save-prominent" id="btn-event-save">Salva modifiche</button>
                <div style="display:flex; gap:4px;">
                    <button type="button" class="small-btn" id="btn-event-del" style="flex:1; background:#b91c1c; color:#fff;">Elimina</button>
                    <button type="button" class="small-btn" id="btn-close-event-settings" style="flex:1; background:#64748b; color:#fff;">Chiudi</button>
                </div>
            </div>
        </div>

        <!-- AVVISO CONTESTUALE IN SOLA LETTURA -->
        <div id="readonly-notice" class="sitac-readonly-hint">
            Modalità <b>Sola Lettura</b>. Acceda come Operatore in alto per attivare simboli, disegno e GPS.
        </div>

        <!-- 3. BLOCCO OPERATIVO: SIMBOLI E DISEGNO (COMPARE SOLO PER GLI OPERATORI) -->
        <details class="acc-section operator-only-section" id="acc-tactical" style="display:none;" open>
            <summary><span id="legend-header">Simboli e Disegno Tattico</span></summary>
            <div class="acc-body">
                <label for="scenario-select"><b>Scenario:</b></label>
                <select id="scenario-select">
                    <option value="SCENARIO_AIB">Scenario AIB - Incendi Boschivi</option>
                    <option value="SCENARIO_IDRO">Scenario Idrogeologico / Frane e Alluvioni</option>
                    <option value="SCENARIO_RICERCA">Scenario Ricerca e Soccorso</option>
                    <option value="SCENARIO_LOGISTICA">Scenario Logistica e Assistenza</option>
                </select>

                <label for="subscenario-select"><b>Sottoscenario:</b></label>
                <select id="subscenario-select"></select>

                <div id="symbol-list"></div>

                <div class="edit-only-box locked" id="draw-tools-box" style="margin-top:8px; padding-top:6px; border-top:1px solid #e2e8f0;">
                    <div style="font-size:11px; font-weight:bold; margin-bottom:4px;">Disegno Libero e Scritte:</div>
                    <div style="display:flex; gap:6px; align-items:center;">
                        <input type="color" id="draw-color-input" value="#dc2626" style="width:42px; height:28px; padding:1px;">
                        <input type="text" id="draw-label-input" placeholder="Testo scritta su mappa..." style="flex:1; margin:0;">
                    </div>
                    <div class="draw-grid">
                        <button type="button" class="draw-tool-btn" id="btn-draw-line">&#9585; Linea</button>
                        <button type="button" class="draw-tool-btn" id="btn-draw-rect">&#9633; Rettangolo</button>
                        <button type="button" class="draw-tool-btn" id="btn-draw-circle">&#9711; Cerchio</button>
                        <button type="button" class="draw-tool-btn" id="btn-draw-triangle">&#9651; Triangolo</button>
                        <button type="button" class="draw-tool-btn" id="btn-draw-text" style="grid-column: span 2; background:#eff6ff; border-color:#2563eb; color:#1d4ed8;">&#9998; Inserisci Scritta</button>
                    </div>
                    <div id="draw-hint" class="event-meta" style="margin-top:4px;">Selezioni uno strumento per disegnare.</div>
                    <button type="button" class="small-btn" id="btn-draw-finish-line" style="display:none; width:100%; margin-top:4px; background:#15803d; color:#fff;">Termina linea</button>
                    <button type="button" class="small-btn" id="btn-draw-cancel" style="display:none; width:100%; margin-top:4px; background:#b91c1c; color:#fff;">Annulla Disegno</button>
                </div>
            </div>
        </details>

        <!-- 4. MAPPE E STRATI (SEMPRE DISPONIBILE, CHIUSO DI DEFAULT) -->
        <details class="acc-section" id="acc-wms">
            <summary><span>Mappe e Strati (Geoportale / GeoJSON)</span></summary>
            <div class="acc-body">
                <div id="wms-layers-list"></div>
            </div>
        </details>

        <!-- 5. INTERVENTI E SQUADRE (DIARIO CONDIVISO) -->
        <details class="acc-section" id="acc-interventi">
            <summary><span>Interventi e Note Squadre</span></summary>
            <div class="acc-body">
                <div id="cloud-collab-box" style="display:none;">
                    <div id="cloud-entries-list" style="max-height:130px; overflow-y:auto;"></div>
                    <div class="edit-only-box locked" id="cloud-entry-add-box" style="margin-top:5px;">
                        <input type="text" id="cloud-entry-input" placeholder="Aggiornamento squadra / nota...">
                        <button type="button" class="small-btn" id="btn-cloud-add-entry" style="width:100%; background:#0f766e; color:#fff;">Invia Nota Online</button>
                    </div>
                    <details style="margin-top:6px; font-size:10px;">
                        <summary style="cursor:pointer; color:#64748b;">Cronologia modifiche</summary>
                        <div id="cloud-history-list" style="max-height:80px; overflow-y:auto; margin-top:3px;"></div>
                    </details>
                </div>
                <div id="cloud-collab-empty" class="event-meta">Selezioni un evento per vedere le note delle squadre.</div>
            </div>
        </details>

        <!-- 6. POSIZIONI GPS E CONDIVISIONE (COMPARE SOLO PER GLI OPERATORI) -->
        <details class="acc-section operator-only-section" id="acc-gps" style="display:none;">
            <summary><span>GPS e Invito Operatori</span></summary>
            <div class="acc-body">
                <div id="gps-status" class="gps-share-box">GPS non ancora rilevato.</div>
                <div id="live-gps-summary" class="event-meta">Squadre sull'evento: nessuna rilevata.</div>
                <div style="display:flex; gap:4px; margin-top:4px;">
                    <button type="button" class="small-btn" id="btn-gps-locate" style="flex:1; background:#0369a1; color:#fff;">Traccia Squadre</button>
                    <button type="button" class="small-btn" id="btn-gps-live-toggle" style="flex:1; background:#0f766e; color:#fff;">Aggiungi squadra</button>
                </div>
                <div style="display:flex; gap:4px; margin-top:4px;">
                    <button type="button" class="small-btn" id="btn-gps-share" style="flex:1; background:#15803d; color:#fff;">Trova coordinate mappa</button>
                    <button type="button" class="small-btn" id="btn-invite-event" style="flex:1; background:#7c3aed; color:#fff;">Link Evento</button>
                </div>
                <div id="gps-link-box" class="gps-coords-line" style="display:none;"></div>
            </div>
        </details>

        <!-- 7. ALTRE OPZIONI BACKUP JSON (COMPARE SOLO PER GLI OPERATORI) -->
        <details class="acc-section operator-only-section" id="acc-backup" style="display:none;">
            <summary><span>Backup File (Esporta / Importa JSON)</span></summary>
            <div class="acc-body">
                <div style="display:flex; gap:4px;">
                    <button type="button" class="small-btn" id="btn-event-export" style="flex:1; background:#334155; color:#fff;">Esporta JSON</button>
                    <button type="button" class="small-btn" id="btn-event-import" style="flex:1; background:#475569; color:#fff;">Importa JSON</button>
                    <input type="file" id="event-import-file" accept=".json,application/json" style="display:none;">
                </div>
            </div>
        </details>

        <div id="log-container" style="display:none;"></div>

        <div class="legal-note">
            <b>Nota d'uso:</b> supporto cartografico e formativo (SITAC — Mappe Operative). Non sostituisce i sistemi ufficiali di allertamento.
        </div>
    </div>
</div>

<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js" crossorigin="anonymous"></script>
<script src="js/config-simboli.js"></script>
<script src="js/cloud-eventi.js"></script>
<script src="js/gps-meteo.js"></script>
<script src="js/disegno-mappa.js"></script>
<script>
(function() {
    const ADMIN_PASSWORD = "mellon";

    let operatorModeActive = false;
    let isEditable = false;
    let currentEventPassword = "";
    let currentEventIsTest = true;
    let currentEventFolder = "";
    const unlockedEventIds = {};
    let currentOperator = "";
    let currentOperatorEmail = "";
    let currentOperatorRole = "DOS / Responsabile";
    let currentLat = "46.16";
    let currentLng = "10.33";
    let hasGpsFix = false;
    let map = null;
    let gpsMarker = null;
    let sharedGpsMarker = null;
    let markerCounter = 0;
    let polyCounter = 0;
    let textLabelCounter = 0;
    let currentEventId = "";
    const markersRegistry = {};
    const polygonsRegistry = {};
    const textLabelsRegistry = {};
    const overlayRegistry = {};
    const logsRegistry = [];

    function getCloud() {
        return window.SITAC_CLOUD || {};
    }

    function getGpsMeteo() {
        return window.SITAC_GPS_METEO || {};
    }

    function getDisegno() {
        return window.SITAC_DISEGNO || {};
    }

    function setDiag(msg, isError) {
        const el = document.getElementById("diag-banner");
        if (!el) return;
        if (isError) {
            el.style.display = "block";
            el.textContent = msg;
            el.style.background = "#fee2e2";
            el.style.color = "#991b1b";
            el.style.borderColor = "#f87171";
        } else {
            el.style.display = "none";
        }
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function isEventUnlocked(evId) {
        if (!evId) return true;
        return Boolean(unlockedEventIds[evId]);
    }

    function canViewProtectedEventData() {
        if (!currentEventId) return true;
        if (currentEventIsTest) return true;
        return isEventUnlocked(currentEventId);
    }

    function serializeCurrentState(titleOverride) {
        const cloud = getCloud();
        const center = map ? map.getCenter() : { lat: parseFloat(currentLat), lng: parseFloat(currentLng) };
        const zoom = map ? map.getZoom() : 13;
        const titleInput = document.getElementById("event-title-input");
        const typedTitle = (titleOverride || (titleInput ? titleInput.value.trim() : "")).trim();
        const storedEvents = typeof cloud.safeReadStorage === "function" ? cloud.safeReadStorage() : [];
        const existing = storedEvents.find(function(ev) { return ev.id === currentEventId; });
        const finalTitle = typedTitle || (existing ? existing.title : ("Evento " + new Date().toLocaleDateString("it-IT")));

        const markersData = Object.keys(markersRegistry).map(function(k) {
            const e = markersRegistry[k];
            const ll = e.marker ? e.marker.getLatLng() : center;
            return {
                uid: e.uid, symId: e.sym.id, stato: e.stato, nota: e.nota || "",
                noteInterne: e.noteInterne || "", autore: e.autore, ora: e.ora,
                scale: e.scale, stretchX: e.stretchX, stretchY: e.stretchY,
                rot: e.rot, baseZoom: e.baseZoom, lat: ll.lat, lng: ll.lng
            };
        });

        const polygonsData = [];
        const linesData = [];

        Object.keys(polygonsRegistry).forEach(function(k) {
            const p = polygonsRegistry[k];
            let pts = p.points || [];
            if (p.shapeType === "CIRCLE" && p.layer && p.layer.getLatLng) {
                const cLl = p.layer.getLatLng();
                pts = [[cLl.lat, cLl.lng]];
            } else if (p.layer && p.layer.getLatLngs) {
                const raw = p.layer.getLatLngs();
                const arr = Array.isArray(raw[0]) ? raw[0] : raw;
                pts = (arr || []).map(function(pt) {
                    return Array.isArray(pt) ? pt : [pt.lat, pt.lng];
                });
            }
            const item = {
                uid: p.uid, num: p.num, shapeType: p.shapeType || "POLYGON",
                radius: p.radius || 0, points: pts, color: p.color,
                nota: p.nota, scenarioLabel: p.scenarioLabel, autore: p.autore, ora: p.ora
            };
            polygonsData.push(item);
            if (p.shapeType === "LINE") {
                linesData.push(item);
            }
        });

        const textLabelsData = Object.keys(textLabelsRegistry).map(function(k) {
            const t = textLabelsRegistry[k];
            const ll = t.marker ? t.marker.getLatLng() : center;
            return {
                uid: t.uid, text: t.text, color: t.color,
                lat: ll.lat, lng: ll.lng, autore: t.autore, ora: t.ora
            };
        });

        const pwdInputEl = document.getElementById("event-pwd-input");
        const typedPwd = pwdInputEl ? pwdInputEl.value : "";
        const finalPwd = typedPwd || currentEventPassword || (existing ? (existing.editPassword || "") : "");
        const typeEl = document.getElementById("event-type-select");
        const isTestVal = typeEl && typeEl.value ? (typeEl.value === "TEST") : currentEventIsTest;
        const folderEl = document.getElementById("event-folder-select");
        const folderVal = (folderEl && folderEl.value) ? folderEl.value : (currentEventFolder || (isTestVal ? "prove" : "Corteno Golgi"));

        return {
            id: currentEventId || "",
            title: finalTitle,
            editPassword: finalPwd,
            isTest: isTestVal,
            folder: folderVal,
            savedAt: new Date().toLocaleString("it-IT"),
            operator: currentOperator || (existing ? existing.operator : "Operatore"),
            scenario: document.getElementById("scenario-select").value,
            subscenario: document.getElementById("subscenario-select").value,
            stato: "PLANNED",
            mapCenter: { lat: center.lat, lng: center.lng, zoom: zoom },
            markers: markersData,
            polygons: polygonsData,
            lines: linesData,
            textLabels: textLabelsData,
            logs: logsRegistry.slice()
        };
    }

    function loadEventIntoMap(ev) {
        if (!ev) return;
        const cloud = getCloud();
        const disegno = getDisegno();
        const gm = getGpsMeteo();
        clearMapElements();

        currentEventId = ev.id;
        currentEventPassword = ev.editPassword || "";
        currentEventIsTest = Boolean(ev.isTest);
        currentEventFolder = ev.folder || (currentEventIsTest ? "prove" : "Corteno Golgi");

        const typeEl = document.getElementById("event-type-select");
        if (typeEl) typeEl.value = currentEventIsTest ? "TEST" : "REAL";
        if (typeof cloud.refreshFolderDropdowns === "function") {
            cloud.refreshFolderDropdowns(currentEventFolder);
        }

        const lockedReal = !currentEventIsTest && !isEventUnlocked(ev.id);
        const cleanTitle = typeof cloud.cleanDisplayTitle === "function" ? cloud.cleanDisplayTitle(ev.title) : ev.title;
        document.getElementById("event-title-input").value = lockedReal ? "" : (cleanTitle || "");
        document.getElementById("event-pwd-input").value = "";

        if (lockedReal) {
            document.getElementById("event-active-info").innerHTML =
                "<b>[REALE — PROTETTO]</b> • Cartella: <b>" + escapeHtml(currentEventFolder) + "</b>" +
                "<br><span style='color:#b91c1c;font-weight:bold;'>Premi 'Sblocca' in alto per accedere.</span>";
            if (typeof cloud.refreshEventDropdown === "function") cloud.refreshEventDropdown(currentEventId);
            applyEditStateToUi();
            if (typeof gm.aggiornaMarkerOperatoriRemoti === "function") gm.aggiornaMarkerOperatoriRemoti();
            return;
        }

        document.getElementById("event-active-info").innerHTML =
            "Cartella: <b>" + escapeHtml(currentEventFolder) + "</b> &bull; " +
            (currentEventIsTest ? "Test/Prova" : "Evento Reale") +
            (ev.operator ? " &bull; Da: " + escapeHtml(ev.operator) : "");

        if (ev.scenario && document.getElementById("scenario-select").querySelector('option[value="' + ev.scenario + '"]')) {
            document.getElementById("scenario-select").value = ev.scenario;
        }
        if (typeof disegno.populateSubscenarios === "function") disegno.populateSubscenarios();
        if (ev.subscenario && document.getElementById("subscenario-select").querySelector('option[value="' + ev.subscenario + '"]')) {
            document.getElementById("subscenario-select").value = ev.subscenario;
        }
        if (typeof disegno.renderSimboli === "function") disegno.renderSimboli();

        if (map && ev.mapCenter) {
            map.setView([ev.mapCenter.lat, ev.mapCenter.lng], ev.mapCenter.zoom || 13);
        }

        let maxM = 0;
        (ev.markers || []).forEach(function(m) {
            const n = parseInt(String(m.uid || "").replace(/\D+/g, ""), 10);
            if (!isNaN(n) && n > maxM) maxM = n;
            if (typeof disegno.addMarkerFromData === "function") {
                disegno.addMarkerFromData({
                    uid: m.uid, symId: m.symId, stato: m.stato, nota: m.nota || "",
                    noteInterne: m.noteInterne || "", autore: m.autore, ora: m.ora,
                    scale: m.scale, stretchX: m.stretchX, stretchY: m.stretchY,
                    rot: m.rot, baseZoom: m.baseZoom, latlng: [m.lat, m.lng], openPopup: false
                });
            }
        });
        markerCounter = maxM;

        let maxP = 0;
        const combinedShapes = [];
        const seenShapeUids = {};
        (ev.polygons || []).forEach(function(p) {
            if (p && p.uid) seenShapeUids[p.uid] = true;
            combinedShapes.push(p);
        });
        (ev.lines || []).forEach(function(l) {
            if (!l || (l.uid && seenShapeUids[l.uid])) return;
            combinedShapes.push(Object.assign({ shapeType: "LINE" }, l));
        });

        combinedShapes.forEach(function(p) {
            if (!p) return;
            const pNum = parseInt(p.num, 10) || parseInt(String(p.uid || "").replace(/\D+/g, ""), 10) || 0;
            if (pNum > maxP) maxP = pNum;
            if (typeof disegno.addShapeToMap === "function") {
                disegno.addShapeToMap({
                    uid: p.uid, num: pNum || (++polyCounter), shapeType: p.shapeType || "POLYGON",
                    radius: p.radius || 0, points: p.points || [], color: p.color || "#c0392b",
                    nota: p.nota || "", scenarioLabel: p.scenarioLabel || "Disegno",
                    autore: p.autore || "Operatore", ora: p.ora || "", openPopup: false
                });
            }
        });
        if (maxP > polyCounter) polyCounter = maxP;

        let maxT = 0;
        (ev.textLabels || []).forEach(function(t) {
            const tNum = parseInt(String(t.uid || "").replace(/\D+/g, ""), 10) || 0;
            if (tNum > maxT) maxT = tNum;
            if (typeof disegno.addFreeTextToMap === "function") {
                disegno.addFreeTextToMap({
                    uid: t.uid, text: t.text || "Nota", color: t.color || "#dc2626",
                    latlng: [t.lat, t.lng], autore: t.autore || "Operatore", ora: t.ora || "", openPopup: false
                });
            }
        });
        if (maxT > textLabelCounter) textLabelCounter = maxT;

        if (Array.isArray(ev.logs)) {
            ev.logs.forEach(function(line) { logsRegistry.push(line); });
        }
        if (typeof cloud.refreshEventDropdown === "function") cloud.refreshEventDropdown(currentEventId);
        applyEditStateToUi();
        if (typeof gm.aggiornaMarkerOperatoriRemoti === "function") gm.aggiornaMarkerOperatoriRemoti();
    }

    function canEditCurrentEvent() {
        if (!operatorModeActive) return false;
        if (!currentEventId) return true;
        if (currentEventIsTest && !currentEventPassword) return true;
        return Boolean(unlockedEventIds[currentEventId]);
    }

    function applyEditStateToUi() {
        const cloud = getCloud();
        const disegno = getDisegno();
        const gm = getGpsMeteo();
        isEditable = canEditCurrentEvent();

        const lockBtn = document.getElementById("btn-unlock-event");
        const loginToggleBtn = document.getElementById("btn-toggle-login-box");
        const logoutBtn = document.getElementById("btn-lock");
        const badge = document.getElementById("event-lock-badge");
        const statusEl = document.getElementById("status-lock");
        const opBar = document.getElementById("operator-event-bar");
        const roNotice = document.getElementById("readonly-notice");

        if (opBar) opBar.style.display = operatorModeActive ? "block" : "none";
        if (roNotice) roNotice.style.display = operatorModeActive ? "none" : "block";
        if (loginToggleBtn) loginToggleBtn.style.display = operatorModeActive ? "none" : "inline-block";
        if (logoutBtn) logoutBtn.style.display = operatorModeActive ? "inline-block" : "none";

        document.querySelectorAll(".operator-only-section").forEach(function(el) {
            el.style.display = operatorModeActive ? "block" : "none";
        });
        const accInterventi = document.getElementById("acc-interventi");
        const hasEventUnlock = Boolean(currentEventId && unlockedEventIds[currentEventId]);
        if (accInterventi) {
            accInterventi.style.display = hasEventUnlock ? "block" : "none";
        }

        const needsUnlock = Boolean(currentEventId) && (
            (!currentEventIsTest && !isEventUnlocked(currentEventId)) ||
            (operatorModeActive && currentEventPassword && !isEventUnlocked(currentEventId))
        );
        if (lockBtn) lockBtn.style.display = needsUnlock ? "inline-block" : "none";

        if (!operatorModeActive) {
            if (statusEl) statusEl.innerHTML = "Stato: <b>Sola Lettura</b>";
            if (badge) {
                badge.style.display = needsUnlock ? "block" : "none";
                badge.textContent = needsUnlock ? "Evento protetto da password" : "";
            }
        } else {
            if (statusEl) {
                statusEl.innerHTML = "Operatore: <b>" + escapeHtml(currentOperator) + "</b>";
            }
            if (badge) {
                badge.style.display = "block";
                badge.textContent = isEditable ? "Modifica attiva" : "Evento bloccato (premi Sblocca)";
            }
        }

        if (!operatorModeActive && typeof cloud.toggleEventEditorPanel === "function") {
            cloud.toggleEventEditorPanel(false);
        }

        document.querySelectorAll(".edit-only-box").forEach(function(el) {
            if (isEditable) el.classList.remove("locked");
            else el.classList.add("locked");
        });
        if (typeof disegno.renderSimboli === "function") disegno.renderSimboli();
        if (typeof cloud.renderCloudCollaboration === "function") cloud.renderCloudCollaboration(currentEventId);
        if (typeof gm.aggiornaMarkerOperatoriRemoti === "function") gm.aggiornaMarkerOperatoriRemoti();

        Object.keys(markersRegistry).forEach(function(k) {
            const entry = markersRegistry[k];
            if (entry.marker && entry.marker.dragging) {
                if (isEditable) entry.marker.dragging.enable();
                else entry.marker.dragging.disable();
            }
            if (typeof disegno.aggiornaIconaMarker === "function") disegno.aggiornaIconaMarker(entry);
        });
        Object.keys(textLabelsRegistry).forEach(function(k) {
            const t = textLabelsRegistry[k];
            if (t.marker && t.marker.dragging) {
                if (isEditable) t.marker.dragging.enable();
                else t.marker.dragging.disable();
            }
            if (typeof disegno.getFreeTextPopupContent === "function") {
                t.marker.setPopupContent(disegno.getFreeTextPopupContent(t));
            }
        });
        Object.keys(polygonsRegistry).forEach(function(k) {
            const p = polygonsRegistry[k];
            if (typeof disegno.getPolygonPopupContent === "function") {
                p.layer.setPopupContent(disegno.getPolygonPopupContent(p, p.elevations));
            }
        });
    }

    function promptUnlockCurrentEvent() {
        if (!currentEventId) {
            if (!operatorModeActive) {
                const loginBox = document.getElementById("login-area");
                if (loginBox) loginBox.style.display = "block";
                alert("Inserisca Nome/Qualifica e clicchi su 'Attiva Operatore'.");
                return false;
            }
            applyEditStateToUi();
            return true;
        }
        if (isEventUnlocked(currentEventId)) {
            applyEditStateToUi();
            return true;
        }
        const entered = prompt("Inserisca la password dell'evento oppure la password amministratore:");
        if (entered === null) return false;
        const okEventPwd = currentEventPassword && entered === currentEventPassword;
        const okAdminPwd = entered === ADMIN_PASSWORD;
        if (!okEventPwd && !okAdminPwd) {
            alert("Password errata.");
            return false;
        }
        unlockedEventIds[currentEventId] = true;
        const cloud = getCloud();
        const list = typeof cloud.safeReadStorage === "function" ? cloud.safeReadStorage() : [];
        const found = list.find(function(ev) { return ev.id === currentEventId; });
        if (found) {
            loadEventIntoMap(found);
        } else {
            applyEditStateToUi();
        }
        return true;
    }

    function sbloccaModifica() {
        const nome = document.getElementById("op-name-input").value.trim();
        const email = document.getElementById("op-email-input").value.trim();
        const role = document.getElementById("op-role-input").value.trim() || "DOS / Responsabile";
        if (!nome) {
            const loginBox = document.getElementById("login-area");
            if (loginBox) loginBox.style.display = "block";
            return alert("Inserire Nome e Cognome / Qualifica dell'operatore.");
        }

        currentOperator = nome;
        currentOperatorEmail = email;
        currentOperatorRole = role;
        operatorModeActive = true;

        document.getElementById("login-area").style.display = "none";
        applyEditStateToUi();
        return true;
    }

    function bloccaModifica() {
        const disegno = getDisegno();
        if (typeof disegno.cancelActiveDraw === "function") disegno.cancelActiveDraw();
        if (typeof disegno.clearSelectedMarker === "function") disegno.clearSelectedMarker();
        operatorModeActive = false;
        isEditable = false;
        currentOperator = "";
        document.getElementById("login-area").style.display = "none";
        applyEditStateToUi();
    }

    function registraLog(testo) {
        const ora = new Date().toLocaleTimeString();
        const autore = currentOperator || "Consultazione";
        logsRegistry.push("[" + ora + "] " + autore + ": " + testo);
    }

    function clearMapElements() {
        const disegno = getDisegno();
        if (typeof disegno.cancelActiveDraw === "function") disegno.cancelActiveDraw();
        if (typeof disegno.clearSelectedMarker === "function") disegno.clearSelectedMarker();
        Object.keys(markersRegistry).forEach(function(k) {
            if (map && markersRegistry[k].marker) map.removeLayer(markersRegistry[k].marker);
            delete markersRegistry[k];
        });
        Object.keys(polygonsRegistry).forEach(function(k) {
            if (map && polygonsRegistry[k].layer) map.removeLayer(polygonsRegistry[k].layer);
            delete polygonsRegistry[k];
        });
        Object.keys(textLabelsRegistry).forEach(function(k) {
            if (map && textLabelsRegistry[k].marker) map.removeLayer(textLabelsRegistry[k].marker);
            delete textLabelsRegistry[k];
        });
        markerCounter = 0;
        polyCounter = 0;
        textLabelCounter = 0;
        logsRegistry.length = 0;
    }

    window.SITAC_APP = {
        getMap: function() { return map; },
        getIsEditable: function() { return isEditable; },
        getOperatorModeActive: function() { return operatorModeActive; },
        getCurrentEventId: function() { return currentEventId; },
        setInitialEventId: function(id) { currentEventId = id || ""; },
        setCurrentEventState: function(id, pwd, isTest, folder) {
            currentEventId = id || "";
            currentEventPassword = pwd || "";
            if (typeof isTest === "boolean") currentEventIsTest = isTest;
            if (typeof folder === "string") currentEventFolder = folder;
        },
        getCurrentEventPassword: function() { return currentEventPassword; },
        getUnlockedEventIds: function() { return unlockedEventIds; },
        isEventUnlocked: isEventUnlocked,
        canViewProtectedEventData: canViewProtectedEventData,
        getCurrentOperator: function() { return currentOperator; },
        getCurrentOperatorEmail: function() { return currentOperatorEmail; },
        getCurrentOperatorRole: function() { return currentOperatorRole; },
        getCurrentLat: function() { return currentLat; },
        getCurrentLng: function() { return currentLng; },
        getHasGpsFix: function() { return hasGpsFix; },
        setGpsCoords: function(lat, lng, fix) {
            currentLat = String(lat);
            currentLng = String(lng);
            hasGpsFix = Boolean(fix);
        },
        getGpsMarker: function() { return gpsMarker; },
        setGpsMarker: function(m) { gpsMarker = m; },
        setSharedGpsMarker: function(m) { sharedGpsMarker = m; },
        getMarkersRegistry: function() { return markersRegistry; },
        getPolygonsRegistry: function() { return polygonsRegistry; },
        getTextLabelsRegistry: function() { return textLabelsRegistry; },
        getOverlayRegistry: function() { return overlayRegistry; },
        nextMarkerCounter: function() { return (++markerCounter); },
        nextPolyCounter: function() { return (++polyCounter); },
        getPolyCounter: function() { return polyCounter; },
        nextTextLabelCounter: function() { return (++textLabelCounter); },
        escapeHtml: escapeHtml,
        setDiag: setDiag,
        registraLog: registraLog,
        sbloccaModifica: sbloccaModifica,
        promptUnlockCurrentEvent: promptUnlockCurrentEvent,
        applyEditStateToUi: applyEditStateToUi,
        serializeCurrentState: serializeCurrentState,
        loadEventIntoMap: loadEventIntoMap,
        clearMapElements: clearMapElements,
        aggiornaMarkerOperatoriRemoti: function() {
            const gm = getGpsMeteo();
            if (typeof gm.aggiornaMarkerOperatoriRemoti === "function") {
                gm.aggiornaMarkerOperatoriRemoti();
            }
        }
    };

    function setMeteoExpanded(expanded) {
        const widget = document.getElementById("meteo-widget");
        const logoBtn = document.getElementById("btn-meteo-logo-toggle");
        const panel = document.getElementById("meteo-panel");
        if (!widget || !panel) return;
        if (expanded) {
            widget.classList.remove("collapsed");
            if (logoBtn) logoBtn.style.display = "none";
            panel.style.display = "block";
        } else {
            widget.classList.add("collapsed");
            if (logoBtn) logoBtn.style.display = "flex";
            panel.style.display = "none";
        }
    }

    function initApp() {
        const cloud = getCloud();
        const gpsMeteo = getGpsMeteo();
        const disegno = getDisegno();

        const btnMeteoLogo = document.getElementById("btn-meteo-logo-toggle");
        if (btnMeteoLogo) {
            btnMeteoLogo.addEventListener("click", function() {
                setMeteoExpanded(true);
                if (typeof gpsMeteo.aggiornaMeteoVento === "function") {
                    gpsMeteo.aggiornaMeteoVento();
                }
            });
        }

        const btnToggleMeteo = document.getElementById("btn-toggle-meteo");
        if (btnToggleMeteo) {
            btnToggleMeteo.addEventListener("click", function() {
                setMeteoExpanded(false);
            });
        }

        const btnToggleToolbar = document.getElementById("btn-toggle-toolbar");
        if (btnToggleToolbar) {
            btnToggleToolbar.addEventListener("click", function() {
                const tb = document.getElementById("toolbar");
                const content = document.getElementById("toolbar-content");
                const titleEl = document.getElementById("toolbar-main-title");
                if (!tb || !content) return;
                const isCollapsed = tb.classList.toggle("collapsed");
                content.style.display = isCollapsed ? "none" : "block";
                if (titleEl) titleEl.textContent = isCollapsed ? "SITAC" : "SITAC — MAPPE OPERATIVE";
                this.textContent = isCollapsed ? "Apri Barra" : "Riduci Barra";
            });
        }

        document.getElementById("btn-toggle-login-box").addEventListener("click", function() {
            const box = document.getElementById("login-area");
            box.style.display = (box.style.display === "none") ? "block" : "none";
        });
        document.getElementById("btn-cancel-login").addEventListener("click", function() {
            document.getElementById("login-area").style.display = "none";
        });

        document.getElementById("btn-toggle-event-settings").addEventListener("click", function() {
            if (typeof cloud.toggleEventEditorPanel === "function") cloud.toggleEventEditorPanel();
        });
        document.getElementById("btn-close-event-settings").addEventListener("click", function() {
            if (typeof cloud.toggleEventEditorPanel === "function") cloud.toggleEventEditorPanel(false);
        });

        document.getElementById("event-folder-filter").addEventListener("change", function() {
            if (typeof cloud.refreshEventDropdown === "function") cloud.refreshEventDropdown(currentEventId);
        });

        document.getElementById("event-select").addEventListener("change", function() {
            const chosenId = this.value;
            if (!chosenId) return;
            const list = typeof cloud.safeReadStorage === "function" ? cloud.safeReadStorage() : [];
            const found = list.find(function(ev) { return ev.id === chosenId; });
            if (found) {
                if (!found.isTest && !isEventUnlocked(found.id)) {
                    currentEventId = found.id;
                    currentEventPassword = found.editPassword || "";
                    currentEventIsTest = false;
                    currentEventFolder = found.folder || "Corteno Golgi";
                    if (!promptUnlockCurrentEvent()) {
                        loadEventIntoMap(found);
                        return;
                    }
                }
                loadEventIntoMap(found);
            }
        });

        document.getElementById("btn-create-folder").addEventListener("click", function() {
            if (typeof cloud.handleCreateFolder === "function") cloud.handleCreateFolder();
        });

        document.getElementById("btn-gate-readonly").addEventListener("click", function() {
            const gName = document.getElementById("gate-name").value.trim();
            const gEmail = document.getElementById("gate-email").value.trim();
            const gRole = document.getElementById("gate-role").value.trim();
            if (gName) document.getElementById("op-name-input").value = gName;
            if (gEmail) document.getElementById("op-email-input").value = gEmail;
            if (gRole) document.getElementById("op-role-input").value = gRole;
            document.getElementById("entry-gate").style.display = "none";
            applyEditStateToUi();
            if (map) map.invalidateSize();
        });

        document.getElementById("btn-gate-edit").addEventListener("click", function() {
            document.getElementById("op-name-input").value = document.getElementById("gate-name").value.trim();
            document.getElementById("op-email-input").value = document.getElementById("gate-email").value.trim();
            document.getElementById("op-role-input").value = document.getElementById("gate-role").value.trim() || "DOS / Responsabile";
            if (sbloccaModifica()) {
                document.getElementById("entry-gate").style.display = "none";
                if (map) map.invalidateSize();
            }
        });

        document.getElementById("btn-unlock-event").addEventListener("click", promptUnlockCurrentEvent);
        document.getElementById("btn-cloud-sync").addEventListener("click", function() {
            if (typeof cloud.syncFromCloud === "function") cloud.syncFromCloud(currentEventId, false);
        });
        document.getElementById("btn-cloud-add-entry").addEventListener("click", function() {
            if (typeof cloud.handleAddCloudEntry === "function") cloud.handleAddCloudEntry();
        });
        document.getElementById("btn-event-new").addEventListener("click", function() {
            if (typeof cloud.handleNewEvent === "function") cloud.handleNewEvent();
        });
        const btnQuickSave = document.getElementById("btn-quick-save-event");
        if (btnQuickSave) {
            btnQuickSave.addEventListener("click", function() {
                const typeEl = document.getElementById("event-type-select");
                if (!typeEl || !typeEl.value) {
                    if (typeof cloud.toggleEventEditorPanel === "function") {
                        cloud.toggleEventEditorPanel(true);
                    }
                }
                if (typeof cloud.handleSaveEvent === "function") cloud.handleSaveEvent();
            });
        }
        document.getElementById("btn-event-save").addEventListener("click", function() {
            if (typeof cloud.handleSaveEvent === "function") cloud.handleSaveEvent();
        });
        document.getElementById("btn-event-del").addEventListener("click", function() {
            if (typeof cloud.handleDeleteEvent === "function") cloud.handleDeleteEvent();
        });
        document.getElementById("btn-event-export").addEventListener("click", function() {
            if (typeof cloud.handleExportJson === "function") cloud.handleExportJson();
        });
        document.getElementById("btn-event-import").addEventListener("click", function() {
            document.getElementById("event-import-file").click();
        });
        document.getElementById("event-import-file").addEventListener("change", function(e) {
            if (typeof cloud.handleImportJsonFile === "function") cloud.handleImportJsonFile(e);
        });

        document.getElementById("scenario-select").addEventListener("change", function() {
            if (typeof disegno.populateSubscenarios === "function") disegno.populateSubscenarios();
            if (typeof disegno.renderSimboli === "function") disegno.renderSimboli();
        });
        document.getElementById("subscenario-select").addEventListener("change", function() {
            if (typeof disegno.renderSimboli === "function") disegno.renderSimboli();
        });
        document.getElementById("btn-unlock").addEventListener("click", sbloccaModifica);
        document.getElementById("btn-lock").addEventListener("click", bloccaModifica);

        document.getElementById("btn-gps-locate").addEventListener("click", function() {
            if (typeof gpsMeteo.tracciaSquadreEvento === "function") gpsMeteo.tracciaSquadreEvento();
        });
        document.getElementById("btn-gps-live-toggle").addEventListener("click", function() {
            if (typeof gpsMeteo.aggiungiSquadraEvento === "function") gpsMeteo.aggiungiSquadraEvento();
        });
        document.getElementById("btn-gps-share").addEventListener("click", function() {
            if (typeof gpsMeteo.trovaCoordinateMappa === "function") gpsMeteo.trovaCoordinateMappa();
        });
        document.getElementById("btn-invite-event").addEventListener("click", function() {
            if (typeof gpsMeteo.copiaLinkInvitoEvento === "function") gpsMeteo.copiaLinkInvitoEvento();
        });
        document.getElementById("btn-meteo").addEventListener("click", function() {
            if (typeof gpsMeteo.aggiornaMeteoVento === "function") gpsMeteo.aggiornaMeteoVento();
        });

        document.getElementById("btn-draw-line").addEventListener("click", function() {
            if (typeof disegno.startFreeDraw === "function") disegno.startFreeDraw("LINE");
        });
        document.getElementById("btn-draw-rect").addEventListener("click", function() {
            if (typeof disegno.startFreeDraw === "function") disegno.startFreeDraw("RECT");
        });
        document.getElementById("btn-draw-circle").addEventListener("click", function() {
            if (typeof disegno.startFreeDraw === "function") disegno.startFreeDraw("CIRCLE");
        });
        document.getElementById("btn-draw-triangle").addEventListener("click", function() {
            if (typeof disegno.startFreeDraw === "function") disegno.startFreeDraw("TRIANGLE");
        });
        const btnFinishLine = document.getElementById("btn-draw-finish-line");
        if (btnFinishLine) {
            btnFinishLine.addEventListener("click", function() {
                if (typeof disegno.finishCurrentLineDraw === "function") disegno.finishCurrentLineDraw();
            });
        }
        document.getElementById("btn-draw-cancel").addEventListener("click", function() {
            if (typeof disegno.cancelActiveDraw === "function") disegno.cancelActiveDraw();
        });
        document.getElementById("btn-draw-text").addEventListener("click", function() {
            if (!operatorModeActive && !sbloccaModifica()) return;
            if (currentEventId && currentEventPassword && !unlockedEventIds[currentEventId]) {
                if (!promptUnlockCurrentEvent()) return;
            }
            if (!isEditable || !map) return;
            const inp = document.getElementById("draw-label-input");
            const colEl = document.getElementById("draw-color-input");
            const txt = (inp && inp.value.trim()) ? inp.value.trim() : prompt("Inserisci il testo della scritta sulla mappa:");
            if (!txt || !txt.trim()) return;
            const center = map.getCenter();
            if (typeof disegno.addFreeTextToMap === "function") {
                disegno.addFreeTextToMap({
                    text: txt.trim(),
                    color: colEl ? colEl.value : "#dc2626",
                    latlng: [center.lat, center.lng],
                    openPopup: true
                });
            }
            if (inp) inp.value = "";
        });

        if (typeof disegno.populateSubscenarios === "function") disegno.populateSubscenarios();
        if (typeof disegno.renderSimboli === "function") disegno.renderSimboli();
        if (typeof disegno.renderOverlayControls === "function") disegno.renderOverlayControls();
        if (typeof cloud.refreshFolderDropdowns === "function") cloud.refreshFolderDropdowns("");
        if (typeof cloud.refreshEventDropdown === "function") cloud.refreshEventDropdown("");
        applyEditStateToUi();

        if (typeof L === "undefined") {
            setDiag("Mappa offline (Leaflet non raggiungibile)", true);
            return;
        }

        try {
            map = L.map("map", { doubleClickZoom: false }).setView([parseFloat(currentLat), parseFloat(currentLng)], 13);

            const googleSat = L.tileLayer("https://{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}", {
                maxZoom: 20, subdomains: ["mt0", "mt1", "mt2", "mt3"], attribution: "&copy; Google Maps"
            });

            const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
                maxZoom: 19, attribution: "&copy; OpenStreet