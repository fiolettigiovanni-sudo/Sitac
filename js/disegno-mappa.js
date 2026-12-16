(function() {
    let selectedMarkerUid = null;
    let wordResizeState = null;
    let wordRotateState = null;

    let activeDrawMode = null;
    let drawPoints = [];
    let drawDraftLayer = null;
    let drawColor = "#dc2626";
    let drawLabel = "Area perimetrata";

    let activeLineVertexHandles = [];
    let activeLineVertexUid = null;
    const elevationCache = {};
    let openElevationCooldownUntil = 0;

    const activeLegendLayers = {};
    let legendBoxEl = null;
    let legendCustomPos = null;
    let pgraIdentifyMapBound = false;
    let pgraIdentifySeq = 0;

    function getApp() {
        return window.SITAC_APP || {};
    }

    function getConfig() {
        return window.SITAC_CONFIG || {};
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

    function getMap() {
        const app = getApp();
        return typeof app.getMap === "function" ? app.getMap() : null;
    }

    function isEditable() {
        const app = getApp();
        if (typeof app.getIsEditable === "function" && app.getIsEditable()) {
            return true;
        }
        if (typeof app.getOperatorModeActive === "function" && app.getOperatorModeActive()) {
            return true;
        }
        const statusEl = document.getElementById("operator-status") || document.getElementById("stato-badge");
        if (statusEl && /operatore|modifica|attivo/i.test(statusEl.textContent || "") && !/sola lettura/i.test(statusEl.textContent || "")) {
            return true;
        }
        return false;
    }

    function getZoomScaleFactor(entry) {
        const map = getMap();
        if (!map || !entry || typeof entry.baseZoom !== "number") return 1.0;
        return Math.pow(2, map.getZoom() - entry.baseZoom);
    }

    function applyLiveTransformToMarkerDom(entry) {
        if (!entry || !entry.marker) return;
        const el = entry.marker.getElement();
        if (!el) return;
        const shapeEl = el.querySelector(".sitac-shape");
        if (!shapeEl) return;
        const zf = getZoomScaleFactor(entry);
        const effScale = (entry.scale || 1.0) * zf;
        const sx = effScale * (entry.stretchX || 1.0);
        const sy = effScale * (entry.stretchY || 1.0);
        const rDeg = entry.rot || 0;
        shapeEl.style.transform = "rotate(" + rDeg + "deg) scale(" + sx.toFixed(4) + ", " + sy.toFixed(4) + ")";
        const capEl = el.querySelector(".sitac-caption");
        if (capEl) {
            capEl.style.transform = "scale(" + zf.toFixed(4) + ")";
            capEl.style.transformOrigin = "top center";
        }
    }

    window._sitacOpenMarkerPopup = function(uid, ev) {
        if (ev) {
            ev.stopPropagation();
            ev.preventDefault();
        }
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry || !entry.marker) return;
        selectedMarkerUid = uid;
        entry.marker.setPopupContent(getMarkerPopupHtml(entry));
        entry.marker.openPopup();
    };

    window._sitacSelectMarker = function(uid, ev) {
        if (ev) ev.stopPropagation();
        if (selectedMarkerUid === uid) return;
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const prev = selectedMarkerUid;
        selectedMarkerUid = uid;
        if (prev && reg[prev] && reg[prev].marker) {
            aggiornaIconaMarker(reg[prev]);
        }
        if (uid && reg[uid] && reg[uid].marker) {
            aggiornaIconaMarker(reg[uid]);
        }
    };

    window._sitacStartWordResize = function(ev, uid, dir) {
        if (!isEditable()) return;
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry || !entry.marker) return;
        if (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        }
        selectedMarkerUid = uid;
        if (map && map.dragging) map.dragging.disable();
        if (entry.marker.dragging) entry.marker.dragging.disable();
        const pt = (ev && ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
        const zf = getZoomScaleFactor(entry);
        entry.stretchX = Number(((entry.stretchX || 1.0) * zf).toFixed(4));
        entry.stretchY = Number(((entry.stretchY || 1.0) * zf).toFixed(4));
        if (map) entry.baseZoom = map.getZoom();
        wordResizeState = {
            uid: uid,
            dir: dir || "se",
            startX: pt.clientX,
            startY: pt.clientY,
            baseStretchX: entry.stretchX || 1.0,
            baseStretchY: entry.stretchY || 1.0,
            baseScale: entry.scale || 1.0
        };
    };

    function onWordResizeMove(ev) {
        if (!wordResizeState || !isEditable()) return;
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[wordResizeState.uid];
        if (!entry) return;
        if (ev && ev.cancelable) ev.preventDefault();
        const pt = (ev && ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
        const rawDx = pt.clientX - wordResizeState.startX;
        const rawDy = pt.clientY - wordResizeState.startY;
        const dir = wordResizeState.dir;

        const signX = (dir.indexOf("w") !== -1) ? -1 : ((dir.indexOf("e") !== -1) ? 1 : 0);
        const signY = (dir.indexOf("n") !== -1) ? -1 : ((dir.indexOf("s") !== -1) ? 1 : 0);
        const dx = rawDx * signX;
        const dy = rawDy * signY;

        if (signX !== 0 && signY !== 0 && !(ev && ev.altKey)) {
            const delta = (dx + dy) * 0.015;
            const factor = Math.max(0.4, Math.min(4.0, 1 + delta));
            entry.stretchX = Number(Math.max(0.35, Math.min(5.0, wordResizeState.baseStretchX * factor)).toFixed(2));
            entry.stretchY = Number(Math.max(0.35, Math.min(5.0, wordResizeState.baseStretchY * factor)).toFixed(2));
        } else {
            if (signX !== 0) {
                entry.stretchX = Math.max(0.35, Math.min(5.0, Number((wordResizeState.baseStretchX + dx * 0.022).toFixed(2))));
            }
            if (signY !== 0) {
                entry.stretchY = Math.max(0.35, Math.min(5.0, Number((wordResizeState.baseStretchY + dy * 0.022).toFixed(2))));
            }
        }
        applyLiveTransformToMarkerDom(entry);
    }

    function onWordResizeEnd() {
        if (!wordResizeState) return;
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[wordResizeState.uid];
        if (map && map.dragging) map.dragging.enable();
        if (entry && entry.marker && entry.marker.dragging && isEditable()) entry.marker.dragging.enable();
        if (entry) {
            aggiornaIconaMarker(entry);
            if (typeof app.registraLog === "function") {
                app.registraLog("Ridimensionato #" + entry.sym.id + " (L:" + Math.round(entry.stretchX * 100) + "%, A:" + Math.round(entry.stretchY * 100) + "%)");
            }
        }
        wordResizeState = null;
    }

    document.addEventListener("mousemove", onWordResizeMove, { passive: false });
    document.addEventListener("mouseup", onWordResizeEnd);
    document.addEventListener("touchmove", onWordResizeMove, { passive: false });
    document.addEventListener("touchend", onWordResizeEnd);

    window._sitacStartRotate = function(ev, uid) {
        if (!isEditable()) return;
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry || !entry.marker) return;
        if (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        }
        selectedMarkerUid = uid;
        if (map && map.dragging) map.dragging.disable();
        if (entry.marker.dragging) entry.marker.dragging.disable();
        const pt = (ev && ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
        const el = entry.marker.getElement();
        if (!el) return;
        const frame = el.querySelector(".word-frame") || el;
        const rect = frame.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const startAngle = Math.atan2(pt.clientY - cy, pt.clientX - cx) * 180 / Math.PI;
        wordRotateState = {
            uid: uid,
            cx: cx,
            cy: cy,
            startAngle: startAngle,
            baseRot: entry.rot || 0
        };
    };

    function onWordRotateMove(ev) {
        if (!wordRotateState || !isEditable()) return;
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[wordRotateState.uid];
        if (!entry) return;
        if (ev && ev.cancelable) ev.preventDefault();
        const pt = (ev && ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
        const ang = Math.atan2(pt.clientY - wordRotateState.cy, pt.clientX - wordRotateState.cx) * 180 / Math.PI;
        let deg = Math.round(wordRotateState.baseRot + (ang - wordRotateState.startAngle));
        if (ev && ev.shiftKey) deg = Math.round(deg / 15) * 15;
        entry.rot = ((deg % 360) + 360) % 360;
        applyLiveTransformToMarkerDom(entry);
    }

    function onWordRotateEnd() {
        if (!wordRotateState) return;
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[wordRotateState.uid];
        if (map && map.dragging) map.dragging.enable();
        if (entry && entry.marker && entry.marker.dragging && isEditable()) entry.marker.dragging.enable();
        if (entry) {
            aggiornaIconaMarker(entry);
            if (typeof app.registraLog === "function") {
                app.registraLog("Ruotato #" + entry.sym.id + " (" + entry.rot + " deg)");
            }
        }
        wordRotateState = null;
    }

    document.addEventListener("mousemove", onWordRotateMove, { passive: false });
    document.addEventListener("mouseup", onWordRotateEnd);
    document.addEventListener("touchmove", onWordRotateMove, { passive: false });
    document.addEventListener("touchend", onWordRotateEnd);

    document.addEventListener("keydown", function(ev) {
        if (!activeDrawMode) return;
        if (ev.key === "Enter" && activeDrawMode === "LINE") {
            ev.preventDefault();
            finishCurrentLineDraw();
        } else if (ev.key === "Escape") {
            ev.preventDefault();
            cancelActiveDraw();
        }
    });

    function populateSubscenarios() {
        const scenSel = document.getElementById("scenario-select");
        const subSel = document.getElementById("subscenario-select");
        const subMap = getConfig().SUBSCENARIOS_BY_SCENARIO || {};
        if (!scenSel || !subSel) return;
        const list = subMap[scenSel.value] || [{ value: "ALL", label: "Tutti i sottoscenari" }];
        subSel.innerHTML = "";
        list.forEach(function(item) {
            const opt = document.createElement("option");
            opt.value = item.value;
            opt.textContent = item.label;
            subSel.appendChild(opt);
        });
    }

    function classifyOverlayConfig(cfg) {
        const hay = (String(cfg.id || "") + " " + String(cfg.label || "")).toLowerCase();
        if (hay.indexOf("ctr") !== -1) {
            return { macro: "CTR", subgroup: null };
        }
        if (hay.indexOf("aib") !== -1 || hay.indexOf("acqua") !== -1 || hay.indexOf("viabilit") !== -1 || hay.indexOf("linee") !== -1 || hay.indexOf("incendi") !== -1) {
            return { macro: "AIB", subgroup: "AIB Vallecamonica" };
        }
        return { macro: "PAI", subgroup: cfg.subgroup || null };
    }

    function getHostContainerForLegend() {
        const map = getMap();
        if (map && typeof map.getContainer === "function") {
            return map.getContainer();
        }
        return document.getElementById("map") || document.body;
    }

    function makeLegendDraggable(box) {
        if (!box || box._sitacDragBound) return;
        box._sitacDragBound = true;

        let dragState = null;

        function readPoint(ev) {
            if (ev.touches && ev.touches[0]) return ev.touches[0];
            if (ev.changedTouches && ev.changedTouches[0]) return ev.changedTouches[0];
            return ev;
        }

        function onStart(ev) {
            if (ev.target && ev.target.closest && ev.target.closest("button, input, select, a")) {
                return;
            }
            if (typeof ev.button === "number" && ev.button !== 0) return;

            const host = getHostContainerForLegend();
            if (!host) return;
            const hostRect = host.getBoundingClientRect();
            const boxRect = box.getBoundingClientRect();
            const pt = readPoint(ev);

            const startLeft = boxRect.left - hostRect.left;
            const startTop = boxRect.top - hostRect.top;

            box.style.left = Math.round(startLeft) + "px";
            box.style.top = Math.round(startTop) + "px";
            box.style.right = "auto";
            box.style.bottom = "auto";
            box.style.margin = "0";

            const map = getMap();
            if (map && map.dragging) map.dragging.disable();

            if (ev.cancelable) ev.preventDefault();
            ev.stopPropagation();

            dragState = {
                startX: pt.clientX,
                startY: pt.clientY,
                origLeft: startLeft,
                origTop: startTop,
                hostRect: hostRect
            };
        }

        function onMove(ev) {
            if (!dragState) return;
            const pt = readPoint(ev);
            if (!pt) return;
            if (ev.cancelable) ev.preventDefault();

            const dx = pt.clientX - dragState.startX;
            const dy = pt.clientY - dragState.startY;

            const maxLeft = Math.max(4, dragState.hostRect.width - box.offsetWidth - 4);
            const maxTop = Math.max(4, dragState.hostRect.height - box.offsetHeight - 4);

            const nextLeft = Math.max(4, Math.min(maxLeft, dragState.origLeft + dx));
            const nextTop = Math.max(4, Math.min(maxTop, dragState.origTop + dy));

            box.style.left = Math.round(nextLeft) + "px";
            box.style.top = Math.round(nextTop) + "px";
            legendCustomPos = { left: Math.round(nextLeft), top: Math.round(nextTop) };
        }

        function onEnd() {
            if (!dragState) return;
            const map = getMap();
            if (map && map.dragging) map.dragging.enable();
            dragState = null;
        }

        box.addEventListener("mousedown", onStart);
        box.addEventListener("touchstart", onStart, { passive: false });
        document.addEventListener("mousemove", onMove, { passive: false });
        document.addEventListener("mouseup", onEnd);
        document.addEventListener("touchmove", onMove, { passive: false });
        document.addEventListener("touchend", onEnd);
    }

    function ensureLegendBox() {
        const host = getHostContainerForLegend();
        if (!host) return null;

        if (!legendBoxEl) {
            legendBoxEl = document.createElement("div");
            legendBoxEl.id = "sitac-pgra-legend-box";
            legendBoxEl.className = "sitac-pgra-legend";
            legendBoxEl.style.cssText = "position:absolute; left:12px; bottom:56px; z-index:2000; background:rgba(255,255,255,0.96); border:1px solid #64748b; border-radius:6px; padding:7px 9px; font-size:11px; color:#0f172a; max-width:255px; box-shadow:0 3px 10px rgba(15,23,42,0.24); display:none; cursor:grab; user-select:none; touch-action:none; pointer-events:auto;";
            if (typeof L !== "undefined" && L.DomEvent) {
                L.DomEvent.disableClickPropagation(legendBoxEl);
                L.DomEvent.disableScrollPropagation(legendBoxEl);
            }
            makeLegendDraggable(legendBoxEl);
        }

        if (legendBoxEl.parentElement !== host) {
            host.appendChild(legendBoxEl);
        }

        if (legendCustomPos) {
            legendBoxEl.style.left = legendCustomPos.left + "px";
            legendBoxEl.style.top = legendCustomPos.top + "px";
            legendBoxEl.style.right = "auto";
            legendBoxEl.style.bottom = "auto";
            legendBoxEl.style.margin = "0";
        }

        return legendBoxEl;
    }

    function refreshLegendWidget() {
        const box = ensureLegendBox();
        if (!box) return;

        const activeIds = Object.keys(activeLegendLayers).filter(function(k) {
            return Boolean(activeLegendLayers[k]);
        });

        if (activeIds.length === 0) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
        }

        const configs = getConfig().OVERLAY_CONFIGS || [];
        let rowsHtml = "";
        activeIds.forEach(function(id) {
            const cfg = configs.find(function(c) { return c.id === id; });
            if (!cfg || !Array.isArray(cfg.legendItems) || cfg.legendItems.length === 0) return;
            rowsHtml += '<div style="margin-bottom:5px;">' +
                '<div style="font-weight:700; color:#1e293b; margin-bottom:2px;">' + escapeHtml(cfg.label) + '</div>';
            cfg.legendItems.forEach(function(item) {
                rowsHtml += '<div style="display:flex; align-items:center; gap:6px; margin:2px 0;">' +
                    '<span style="display:inline-block; width:13px; height:13px; border-radius:2px; border:1px solid rgba(15,23,42,0.25); background:' + escapeHtml(item.color) + '; flex-shrink:0;"></span>' +
                    '<span style="font-size:10.5px; color:#334155; line-height:1.2;">' + escapeHtml(item.label) + '</span>' +
                '</div>';
            });
            rowsHtml += '</div>';
        });

        if (!rowsHtml) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
        }

        box.innerHTML =
            '<div style="display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #e2e8f0; padding-bottom:3px; margin-bottom:5px; cursor:grab;">' +
                '<b style="font-size:11px; color:#0f172a;">Legenda PGRA (trascina)</b>' +
                '<button type="button" id="btn-toggle-pgra-legend-body" style="border:none; background:transparent; color:#0369a1; font-size:10px; font-weight:700; cursor:pointer; padding:0 2px;">Riduci</button>' +
            '</div>' +
            '<div id="pgra-legend-items-body">' + rowsHtml + '</div>';
        box.style.display = "block";

        const toggleBtn = box.querySelector("#btn-toggle-pgra-legend-body");
        const bodyEl = box.querySelector("#pgra-legend-items-body");
        if (toggleBtn && bodyEl) {
            toggleBtn.addEventListener("click", function(ev) {
                ev.stopPropagation();
                const hidden = bodyEl.style.display === "none";
                bodyEl.style.display = hidden ? "block" : "none";
                toggleBtn.textContent = hidden ? "Riduci" : "Espandi";
            });
        }
    }

    function buildWmsUrl(baseUrl) {
        const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
        if (/\/WMSServer$/i.test(clean) || /\bservice=WMS\b/i.test(clean)) {
            return clean;
        }
        if (/\/MapServer$/i.test(clean)) {
            return clean + "/WMSServer";
        }
        return clean;
    }

    function buildArcgisExportUrl(baseUrl, layersParam, map, opacity) {
        const clean = String(baseUrl || "").trim().replace(/\/+$/, "").replace(/\/WMSServer$/i, "");
        const exportBase = /\/export$/i.test(clean) ? clean : (clean + "/export");
        const size = map && typeof map.getSize === "function" ? map.getSize() : { x: 800, y: 600 };
        const w = Math.max(64, Math.min(2048, Math.round(size.x || 800)));
        const h = Math.max(64, Math.min(2048, Math.round(size.y || 600)));

        let bboxStr = "";
        if (map && typeof map.getBounds === "function" && L && L.CRS && L.CRS.EPSG3857) {
            const b = map.getBounds();
            const nw = L.CRS.EPSG3857.project(b.getNorthWest());
            const se = L.CRS.EPSG3857.project(b.getSouthEast());
            bboxStr = [nw.x, se.y, se.x, nw.y].map(function(n) { return Number(n).toFixed(2); }).join(",");
        }

        const params = new URLSearchParams({
            bbox: bboxStr,
            bboxSR: "3857",
            imageSR: "3857",
            size: w + "," + h,
            format: "png32",
            transparent: "true",
            f: "image"
        });
        if (layersParam) {
            params.set("layers", "show:" + String(layersParam).trim());
        }
        if (typeof opacity === "number" && isFinite(opacity)) {
            params.set("opacity", String(Math.max(0, Math.min(1, opacity))));
        }
        return exportBase + "?" + params.toString();
    }

    function getActiveArcgisConfigs(map) {
        const app = getApp();
        const overlayRegistry = typeof app.getOverlayRegistry === "function" ? app.getOverlayRegistry() : {};
        const configs = getConfig().OVERLAY_CONFIGS || [];
        return configs.filter(function(cfg) {
            return cfg &&
                cfg.type === "arcgis_mapserver" &&
                overlayRegistry[cfg.id] &&
                map &&
                typeof map.hasLayer === "function" &&
                map.hasLayer(overlayRegistry[cfg.id]);
        });
    }

    function formatIdentifyAttributesHtml(attrs) {
        if (!attrs || typeof attrs !== "object") return "";
        const skipKeys = {
            OBJECTID: true,
            Shape: true,
            "Shape.STArea()": true,
            "Shape.STLength()": true
        };
        const entries = Object.keys(attrs)
            .filter(function(k) {
                if (skipKeys[k] || /^shape[._]/i.test(k)) return false;
                const v = attrs[k];
                return v !== null && v !== undefined && String(v).trim() !== "" && String(v).toLowerCase() !== "null";
            })
            .slice(0, 10);

        if (entries.length === 0) return "";
        return entries.map(function(k) {
            return "<div><b>" + escapeHtml(k) + ":</b> " + escapeHtml(attrs[k]) + "</div>";
        }).join("");
    }

    async function queryArcgisLayersFallback(cleanBase, cfg, geom3857Str, seq) {
        const rawList = String(cfg.arcgisLayers || "").trim();
        if (!rawList) return [];
        const layerIds = rawList
            .split(",")
            .map(function(s) { return s.trim(); })
            .filter(function(s) { return /^\d+$/.test(s); })
            .slice(0, 12);

        const found = [];
        for (let idx = 0; idx < layerIds.length; idx++) {
            if (seq !== pgraIdentifySeq) return found;
            const lid = layerIds[idx];
            const qParams = new URLSearchParams({
                f: "json",
                geometry: geom3857Str,
                geometryType: "esriGeometryPoint",
                inSR: "3857",
                spatialRel: "esriSpatialRelIntersects",
                outFields: "*",
                returnGeometry: "false",
                resultRecordCount: "5"
            });
            try {
                const resp = await fetch(cleanBase + "/" + lid + "/query?" + qParams.toString(), {
                    mode: "cors",
                    cache: "no-store"
                });
                if (!resp.ok) continue;
                const data = await resp.json();
                if (!data || data.error || !Array.isArray(data.features)) continue;
                data.features.forEach(function(feat) {
                    found.push({
                        configLabel: cfg.label || "PGRA",
                        layerName: "Layer " + lid,
                        value: "",
                        attributes: (feat && feat.attributes) ? feat.attributes : {}
                    });
                });
            } catch (_e) {}
        }
        return found;
    }

    async function queryArcgisIdentifyForClick(latlng, map) {
        const activeArcgis = getActiveArcgisConfigs(map);
        if (activeArcgis.length === 0 || !map || typeof L === "undefined") return;

        const currentSeq = ++pgraIdentifySeq;
        const size = typeof map.getSize === "function" ? map.getSize() : { x: 800, y: 600 };
        const w = Math.max(64, Math.min(2048, Math.round(size.x || 800)));
        const h = Math.max(64, Math.min(2048, Math.round(size.y || 600)));

        let geomStr = Number(latlng.lng).toFixed(6) + "," + Number(latlng.lat).toFixed(6);
        let srCode = "4326";
        let mapExtentStr = "";

        if (L.CRS && L.CRS.EPSG3857 && typeof map.getBounds === "function") {
            const pt3857 = L.CRS.EPSG3857.project(latlng);
            const b = map.getBounds();
            const nw = L.CRS.EPSG3857.project(b.getNorthWest());
            const se = L.CRS.EPSG3857.project(b.getSouthEast());
            geomStr = Number(pt3857.x).toFixed(2) + "," + Number(pt3857.y).toFixed(2);
            mapExtentStr = [nw.x, se.y, se.x, nw.y]
                .map(function(n) { return Number(n).toFixed(2); })
                .join(",");
            srCode = "3857";
        } else if (typeof map.getBounds === "function") {
            const b = map.getBounds();
            mapExtentStr = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
                .map(function(n) { return Number(n).toFixed(6); })
                .join(",");
        }

        const allResults = [];
        const errors = [];

        for (let i = 0; i < activeArcgis.length; i++) {
            const cfg = activeArcgis[i];
            const cleanBase = String(cfg.url || "").trim().replace(/\/+$/, "").replace(/\/WMSServer$/i, "");
            if (!cleanBase) continue;
            const params = new URLSearchParams({
                f: "json",
                geometry: geomStr,
                geometryType: "esriGeometryPoint",
                sr: srCode,
                layers: "visible",
                tolerance: "15",
                mapExtent: mapExtentStr,
                imageDisplay: w + "," + h + ",96",
                returnGeometry: "false"
            });

            let identifyFailed = false;
            let identifyErrMsg = "";

            try {
                const resp = await fetch(cleanBase + "/identify?" + params.toString(), {
                    mode: "cors",
                    cache: "no-store"
                });
                if (!resp.ok || currentSeq !== pgraIdentifySeq) {
                    identifyFailed = true;
                    identifyErrMsg = "HTTP " + (resp ? resp.status : "err");
                } else {
                    const data = await resp.json();
                    if (data && data.error) {
                        identifyFailed = true;
                        identifyErrMsg = data.error.message || "Errore ArcGIS";
                    } else {
                        const resArr = (data && Array.isArray(data.results)) ? data.results : [];
                        resArr.forEach(function(item) {
                            allResults.push({
                                configLabel: cfg.label || "PGRA",
                                layerName: item.layerName || ("Layer " + (item.layerId !== undefined ? item.layerId : "")),
                                value: item.value,
                                attributes: item.attributes || {}
                            });
                        });
                    }
                }
            } catch (err) {
                identifyFailed = true;
                identifyErrMsg = err && err.message ? err.message : "Errore rete/CORS";
            }

            if (identifyFailed && currentSeq === pgraIdentifySeq && srCode === "3857") {
                const fallbackRows = await queryArcgisLayersFallback(cleanBase, cfg, geomStr, currentSeq);
                if (fallbackRows.length > 0) {
                    fallbackRows.forEach(function(r) { allResults.push(r); });
                } else if (identifyErrMsg) {
                    errors.push((cfg.label || "PGRA") + ": " + identifyErrMsg);
                }
            } else if (identifyFailed && identifyErrMsg) {
                errors.push((cfg.label || "PGRA") + ": " + identifyErrMsg);
            }
        }

        if (currentSeq !== pgraIdentifySeq) return;

        if (allResults.length === 0) {
            const errHtml = errors.length
                ? "<div style='color:#b91c1c; margin-top:4px;'>" + errors.map(escapeHtml).join("<br>") + "</div>"
                : "<div style='color:#64748b;'>Nessun elemento trovato nel punto cliccato.</div>";
            L.popup({ maxWidth: 320, autoPan: true })
                .setLatLng(latlng)
                .setContent("<div style='font-size:11.5px;'><b>Interrogazione PGRA</b><br>" + errHtml + "</div>")
                .openOn(map);
            return;
        }

        const cardsHtml = allResults.slice(0, 6).map(function(r) {
            const attrsHtml = formatIdentifyAttributesHtml(r.attributes);
            const valHtml = (r.value !== undefined && r.value !== null && String(r.value).trim() !== "" && !attrsHtml)
                ? "<div><b>Valore:</b> " + escapeHtml(r.value) + "</div>"
                : "";
            return "<div style='padding:4px 0; border-bottom:1px solid #e2e8f0;'>" +
                "<div style='font-weight:700; color:#0f172a;'>" + escapeHtml(r.layerName) + "</div>" +
                "<div style='font-size:10px; color:#64748b; margin-bottom:2px;'>" + escapeHtml(r.configLabel) + "</div>" +
                (attrsHtml || valHtml || "<div style='color:#64748b;'>Elemento identificato senza campi descrittivi.</div>") +
            "</div>";
        }).join("");

        const popupHtml = "<div style='min-width:220px; max-width:300px; max-height:240px; overflow-y:auto; font-size:11.5px;'>" +
            "<div style='font-weight:700; color:#0369a1; margin-bottom:4px;'>Dati strato PGRA (" + allResults.length + ")</div>" +
            cardsHtml +
        "</div>";

        L.popup({ maxWidth: 320, autoPan: true })
            .setLatLng(latlng)
            .setContent(popupHtml)
            .openOn(map);
    }

    function bindPgraIdentifyOnMap(map) {
        if (!map || pgraIdentifyMapBound) return;
        pgraIdentifyMapBound = true;
        map.on("click", function(ev) {
            if (activeDrawMode) return;
            if (!ev || !ev.latlng) return;
            queryArcgisIdentifyForClick(ev.latlng, map);
        });
    }

    function createArcgisExportOverlay(cfg, map, initialOpacity) {
        bindPgraIdentifyOnMap(map);
        const layersParam = cfg.arcgisLayers ? String(cfg.arcgisLayers).trim() : "0";
        const overlay = L.imageOverlay("", map.getBounds(), {
            opacity: initialOpacity,
            interactive: false,
            crossOrigin: "anonymous",
            attribution: cfg.attribution || "Geoportale Lombardia / PGRA"
        });

        let refreshTimer = null;
        let isAttached = false;
        let requestSeq = 0;

        async function updateExportImage() {
            if (!isAttached || !map || typeof map.hasLayer !== "function" || !map.hasLayer(overlay)) {
                return;
            }
            const bounds = map.getBounds();
            if (!bounds || !bounds.isValid()) return;
            const currentSeq = ++requestSeq;
            const url = buildArcgisExportUrl(cfg.url, layersParam, map, overlay.options.opacity);

            try {
                const resp = await fetch(url);
                if (!resp.ok || currentSeq !== requestSeq || !isAttached) return;
                const contentType = (resp.headers.get("content-type") || "").toLowerCase();
                if (contentType.indexOf("image/") === -1) {
                    return;
                }
                const blob = await resp.blob();
                if (!blob || blob.size === 0 || currentSeq !== requestSeq || !isAttached) return;
                const objectUrl = URL.createObjectURL(blob);
                const prevUrl = overlay._sitacBlobUrl;
                overlay._sitacBlobUrl = objectUrl;
                overlay.setBounds(bounds);
                overlay.setUrl(objectUrl);
                if (prevUrl) {
                    setTimeout(function() { URL.revokeObjectURL(prevUrl); }, 500);
                }
            } catch (_err) {
                if (currentSeq === requestSeq && isAttached) {
                    overlay.setBounds(bounds);
                    overlay.setUrl(url);
                }
            }
        }

        function scheduleRefresh() {
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(updateExportImage, 120);
        }

        overlay.on("add", function() {
            isAttached = true;
            updateExportImage();
            map.on("moveend", scheduleRefresh);
            map.on("zoomend", scheduleRefresh);
        });

        overlay.on("remove", function() {
            isAttached = false;
            if (refreshTimer) {
                clearTimeout(refreshTimer);
                refreshTimer = null;
            }
            if (overlay._sitacBlobUrl) {
                URL.revokeObjectURL(overlay._sitacBlobUrl);
                overlay._sitacBlobUrl = null;
            }
            if (map) {
                map.off("moveend", scheduleRefresh);
                map.off("zoomend", scheduleRefresh);
            }
        });

        overlay.setOpacity = function(op) {
            overlay.options.opacity = op;
            if (typeof L.ImageOverlay.prototype.setOpacity === "function") {
                L.ImageOverlay.prototype.setOpacity.call(overlay, op);
            }
            scheduleRefresh();
        };

        return overlay;
    }

    function createLayerItemElement(cfg) {
        const item = document.createElement("div");
        item.className = "layer-item";
        item.style.cssText = "padding:4px 0; border-bottom:1px solid #e2e8f0;";
        item.innerHTML =
            '<div class="layer-top">' +
                '<label><input type="checkbox" id="wms-chk-' + cfg.id + '"' + (cfg.defaultOn ? ' checked' : '') + '> ' + escapeHtml(cfg.label) + '</label>' +
            '</div>' +
            '<div class="layer-op-row">' +
                '<span>Opacita: <b id="wms-op-val-' + cfg.id + '">' + Math.round(cfg.defaultOpacity * 100) + '%</b></span>' +
                '<input type="range" id="wms-op-' + cfg.id + '" min="0.1" max="1" step="0.05" value="' + cfg.defaultOpacity + '">' +
            '</div>';

        const chk = item.querySelector("#wms-chk-" + cfg.id);
        const rng = item.querySelector("#wms-op-" + cfg.id);
        const valSpan = item.querySelector("#wms-op-val-" + cfg.id);

        const applyOverlayOpacity = function(layer, op) {
            if (!layer) return;
            if (typeof layer.setOpacity === "function") {
                layer.setOpacity(op);
            } else if (typeof layer.setStyle === "function") {
                layer.setStyle({ opacity: op, fillOpacity: Math.min(0.65, op * 0.45) });
            }
        };

        chk.addEventListener("change", function() {
            const map = getMap();
            const app = getApp();
            const overlayRegistry = typeof app.getOverlayRegistry === "function" ? app.getOverlayRegistry() : {};
            if (!map || typeof L === "undefined") return;
            const opVal = parseFloat(rng.value) || cfg.defaultOpacity;

            if (this.checked) {
                if (Array.isArray(cfg.legendItems) && cfg.legendItems.length > 0) {
                    activeLegendLayers[cfg.id] = true;
                    refreshLegendWidget();
                }

                if (cfg.type === "geojson") {
                    const geoUrl = cfg.url || "./geojson/aree_rme_titoloiv_pai.geojson";
                    if (!overlayRegistry[cfg.id]) {
                        fetch(geoUrl + (geoUrl.indexOf("?") === -1 ? "?t=" : "&t=") + Date.now(), {
                            cache: "no-store"
                        })
                            .then(function(r) {
                                if (!r.ok) throw new Error("HTTP " + r.status + " su " + geoUrl);
                                return r.json();
                            })
                            .then(function(gj) {
                                if (!chk.checked) return;
                                const geoLayer = L.geoJSON(gj, {
                                    style: function() {
                                        return {
                                            color: cfg.color || "#dc2626",
                                            weight: 2,
                                            opacity: opVal,
                                            fillColor: cfg.fillColor || cfg.color || "#ef4444",
                                            fillOpacity: Math.min(0.65, opVal * 0.45)
                                        };
                                    },
                                    onEachFeature: function(feature, lyr) {
                                        const props = feature && feature.properties ? feature.properties : {};
                                        const keys = Object.keys(props).slice(0, 6);
                                        const rows = keys.map(function(k) {
                                            return "<b>" + escapeHtml(k) + ":</b> " + escapeHtml(props[k]);
                                        }).join("<br>");
                                        lyr.bindPopup("<div style='font-size:11px;'><b>" + escapeHtml(cfg.label) + "</b>" + (rows ? "<br>" + rows : "") + "</div>");
                                    }
                                });
                                overlayRegistry[cfg.id] = geoLayer;
                                geoLayer.addTo(map);
                            })
                            .catch(function(err) {
                                console.error("[SITAC GeoJSON]", err);
                            });
                    } else {
                        applyOverlayOpacity(overlayRegistry[cfg.id], opVal);
                        overlayRegistry[cfg.id].addTo(map);
                    }
                    return;
                }

                if (cfg.type === "arcgis_mapserver") {
                    if (!overlayRegistry[cfg.id]) {
                        overlayRegistry[cfg.id] = createArcgisExportOverlay(cfg, map, opVal);
                    }
                    applyOverlayOpacity(overlayRegistry[cfg.id], opVal);
                    overlayRegistry[cfg.id].addTo(map);
                    return;
                }

                if (!overlayRegistry[cfg.id]) {
                    overlayRegistry[cfg.id] = L.tileLayer.wms(buildWmsUrl(cfg.url), {
                        layers: cfg.wmsLayers || "0",
                        styles: "",
                        format: "image/png",
                        transparent: true,
                        version: "1.1.1",
                        srs: L.CRS.EPSG3857,
                        opacity: opVal,
                        attribution: cfg.attribution || "Geoportale Lombardia"
                    });
                }
                applyOverlayOpacity(overlayRegistry[cfg.id], opVal);
                overlayRegistry[cfg.id].addTo(map);
            } else {
                if (activeLegendLayers[cfg.id]) {
                    delete activeLegendLayers[cfg.id];
                    refreshLegendWidget();
                }
                if (overlayRegistry[cfg.id]) {
                    map.removeLayer(overlayRegistry[cfg.id]);
                }
            }
        });

        rng.addEventListener("input", function() {
            const app = getApp();
            const overlayRegistry = typeof app.getOverlayRegistry === "function" ? app.getOverlayRegistry() : {};
            const op = parseFloat(this.value) || 0.7;
            valSpan.textContent = Math.round(op * 100) + "%";
            applyOverlayOpacity(overlayRegistry[cfg.id], op);
        });

        return item;
    }

    function createGroupDetails(title, openByDefault, isSubgroup) {
        const det = document.createElement("details");
        det.className = isSubgroup ? "layer-sub-group" : "layer-macro-group";
        det.open = Boolean(openByDefault);
        det.style.cssText = isSubgroup
            ? "margin:4px 0; border:1px solid #e2e8f0; border-radius:4px; background:#ffffff; padding:3px 6px;"
            : "margin-bottom:6px; border:1px solid #cbd5e1; border-radius:5px; background:#f8fafc; padding:4px 6px;";

        const sum = document.createElement("summary");
        sum.style.cssText = isSubgroup
            ? "cursor:pointer; font-size:11px; font-weight:600; color:#1e293b; padding:2px 0;"
            : "cursor:pointer; font-size:11px; font-weight:700; color:#0f172a; padding:2px 0;";
        sum.textContent = title;
        det.appendChild(sum);

        const body = document.createElement("div");
        body.style.cssText = "margin-top:4px; padding-left:4px;";
        det.appendChild(body);

        return { details: det, body: body };
    }

    function renderOverlayControls() {
        const container = document.getElementById("wms-layers-list");
        const configs = (getConfig().OVERLAY_CONFIGS || []).filter(function(cfg) {
            return cfg && cfg.type !== "placeholder";
        });
        if (!container) return;
        container.innerHTML = "";

        const ctrGrp = createGroupDetails("1. CTR", false, false);
        const paiGrp = createGroupDetails("2. Rischi Territoriali e PAI", false, false);
        const pgraSub = createGroupDetails("PGRA Vigente — Sottocategorie", false, true);
        const aibGrp = createGroupDetails("3. AIB", false, false);
        const vcSub = createGroupDetails("AIB Vallecamonica", false, true);

        paiGrp.body.appendChild(pgraSub.details);
        aibGrp.body.appendChild(vcSub.details);

        configs.forEach(function(cfg) {
            const info = classifyOverlayConfig(cfg);
            const row = createLayerItemElement(cfg);
            if (info.macro === "CTR") {
                ctrGrp.body.appendChild(row);
            } else if (info.macro === "AIB") {
                vcSub.body.appendChild(row);
            } else if (info.subgroup === "PGRA Vigente — Sottocategorie") {
                pgraSub.body.appendChild(row);
            } else {
                paiGrp.body.appendChild(row);
            }
        });

        container.appendChild(ctrGrp.details);
        container.appendChild(paiGrp.details);
        container.appendChild(aibGrp.details);
    }

    function buildSymbolGraphicHtml(sym, stato, scale, stretchX, stretchY, rot) {
        const w = (sym.size && sym.size[0]) ? sym.size[0] : 46;
        const h = (sym.size && sym.size[1]) ? sym.size[1] : 22;
        const isPlanned = (stato === "PLANNED");
        const borderStyle = sym.borderStyle || (isPlanned ? "dashed" : "solid");
        const borderWidth = sym.borderWidth || "2px";
        const col = sym.col || "#c0392b";
        const sx = (scale || 1) * (stretchX || 1);
        const sy = (scale || 1) * (stretchY || 1);
        const rDeg = rot || 0;
        const transformCss = "transform: rotate(" + rDeg + "deg) scale(" + sx.toFixed(3) + ", " + sy.toFixed(3) + ");";

        const numStr = String(sym.id).padStart(2, "0");
        const pngSrc = (sym.id >= 1 && sym.id <= 29)
            ? "./symbols/sym_" + numStr + ".png"
            : ((sym.id >= 30 && sym.id <= 59)
                ? "./symbols/sym_" + numStr + "_" + (stato === "ACTIVE" ? "active" : "planned") + ".png"
                : "");

        if (pngSrc) {
            const imgW = (sym.id >= 1 && sym.id <= 29) ? Math.max(w * 1.4, 56) : Math.max(w, 42);
            const imgH = (sym.id >= 1 && sym.id <= 29) ? Math.max(h * 1.4, 34) : Math.max(h, 30);
            return '<div class="sitac-shape" style="' + transformCss + '">' +
                '<img src="' + pngSrc + '" alt="' + escapeHtml(sym.nome) + '" ' +
                'style="max-width:' + imgW + 'px; max-height:' + imgH + 'px; object-fit:contain; display:block;" ' +
                'onerror="this.style.display=\'none\'; if(this.nextElementSibling) this.nextElementSibling.style.display=\'flex\';">' +
                '<div class="sym-box" style="display:none; min-width:' + w + 'px; min-height:' + h + 'px; align-items:center; justify-content:center; border-color:' + col + '; border-style:' + borderStyle + '; border-width:' + borderWidth + '; color:' + col + ';">' + escapeHtml(sym.sigla || sym.tag || sym.id) + '</div>' +
            '</div>';
        }

        const labelTxt = escapeHtml(sym.sigla || sym.tag || sym.id);
        let bg = sym.customBg || (sym.solidBg ? col : "rgba(255,255,255,0.95)");
        let fg = sym.customText || (sym.solidBg ? "#ffffff" : col);
        let extraStyle = "";

        if (sym.tipoBox === "AEREO" || sym.tipoBox === "TERRA") {
            const topFill = isPlanned ? "#ffffff" : col;
            const boxDash = isPlanned ? 'stroke-dasharray="3,2"' : '';
            return '<div class="sitac-shape" style="' + transformCss + '">' +
                '<svg width="' + w + '" height="' + h + '" viewBox="0 0 56 32">' +
                    '<rect x="2" y="2" width="52" height="28" rx="' + (sym.tipoBox === "AEREO" ? "5" : "1") + '" fill="#ffffff" stroke="' + col + '" stroke-width="2" ' + boxDash + '/>' +
                    '<polygon points="2,2 54,2 28,11" fill="' + topFill + '" stroke="' + col + '" stroke-width="1.2"/>' +
                    '<polygon points="2,20 54,20 28,11" fill="' + topFill + '" stroke="' + col + '" stroke-width="1.2"/>' +
                    '<line x1="2" y1="20" x2="54" y2="20" stroke="' + col + '" stroke-width="1.6"/>' +
                    '<text x="28" y="28" text-anchor="middle" font-size="8.5" font-weight="bold" fill="' + col + '">' + labelTxt + '</text>' +
                '</svg></div>';
        }
        if (sym.tipoBox === "SANITARIO") {
            extraStyle = "border-radius:12px;";
        } else if (sym.tipoBox === "AZIONE") {
            extraStyle = "border-radius:4px; background:" + (isPlanned ? "#ffffff" : col) + "; color:" + (isPlanned ? col : "#ffffff") + ";";
        }

        return '<div class="sitac-shape" style="' + transformCss + '">' +
            '<div class="sym-box" style="min-width:' + w + 'px; min-height:' + h + 'px; display:flex; align-items:center; justify-content:center; border-color:' + col + '; border-style:' + borderStyle + '; border-width:' + borderWidth + '; background:' + bg + '; color:' + fg + '; ' + extraStyle + '">' +
            labelTxt +
            '</div></div>';
    }

    function renderSimboli() {
        const listEl = document.getElementById("symbol-list");
        const scenSel = document.getElementById("scenario-select");
        const subSel = document.getElementById("subscenario-select");
        const headerEl = document.getElementById("legend-header");
        const simboli = getConfig().SIMBOLI || [];
        if (!listEl || !scenSel) return;

        const scen = scenSel.value;
        const sub = subSel ? subSel.value : "ALL";
        const stato = "PLANNED";
        const editable = isEditable();

        const filtered = simboli.filter(function(s) {
            if (s.scenario !== scen) return false;
            if (sub && sub !== "ALL" && s.sub !== sub) return false;
            return true;
        });

        if (headerEl) {
            headerEl.textContent = "Scenario e Simboli (" + filtered.length + ")" + (editable ? " [Modifica]" : " [Lettura]");
        }

        listEl.innerHTML = "";
        if (filtered.length === 0) {
            listEl.innerHTML = '<div style="font-size:11px; color:#64748b; padding:6px;">Nessun simbolo trovato per i filtri selezionati.</div>';
            return;
        }

        filtered.forEach(function(sym) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "sym-row";
            btn.style.borderLeftColor = sym.col || "#c0392b";
            btn.innerHTML =
                '<div class="sym-preview">' + buildSymbolGraphicHtml(sym, stato, 0.9, 1, 1, 0) + '</div>' +
                '<div class="sym-label"><b>#' + sym.id + '</b> ' + escapeHtml(sym.nome) + (sym.isPolygonTool ? ' <span style="color:#0369a1;font-weight:bold;">[Disegna Area]</span>' : '') + '</div>';

            btn.addEventListener("click", function() {
                const app = getApp();
                const map = getMap();
                if (typeof app.getOperatorModeActive === "function" && typeof app.sbloccaModifica === "function") {
                    if (!app.getOperatorModeActive() && !app.sbloccaModifica()) return;
                }
                if (typeof app.getCurrentEventId === "function" && typeof app.getCurrentEventPassword === "function" && typeof app.getUnlockedEventIds === "function") {
                    const currentEvId = app.getCurrentEventId();
                    const currentEvPwd = app.getCurrentEventPassword();
                    const unlockedMap = app.getUnlockedEventIds();
                    if (currentEvId && currentEvPwd && unlockedMap && !unlockedMap[currentEvId]) {
                        if (typeof app.promptUnlockCurrentEvent === "function" && !app.promptUnlockCurrentEvent()) return;
                    }
                }
                if (!isEditable()) return;

                if (sym.isPolygonTool) {
                    startFreeDraw("POLYGON", sym.col || "#c0392b", sym.nome);
                    return;
                }

                const center = map ? map.getCenter() : { lat: app.getCurrentLat(), lng: app.getCurrentLng() };
                const uid = "M-" + Date.now() + "-" + app.nextMarkerCounter();
                addMarkerFromData({
                    uid: uid,
                    symId: sym.id,
                    stato: stato,
                    nota: "",
                    noteInterne: "",
                    autore: app.getCurrentOperator() || "Operatore",
                    ora: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
                    scale: 1.0,
                    stretchX: 1.0,
                    stretchY: 1.0,
                    rot: 0,
                    baseZoom: map ? map.getZoom() : 13,
                    latlng: [center.lat, center.lng],
                    openPopup: true
                });
                if (typeof app.registraLog === "function") {
                    app.registraLog("Inserito #" + sym.id + " (" + sym.nome + ")");
                }
            });

            listEl.appendChild(btn);
        });
    }

    function buildMarkerDivIcon(entry) {
        const zf = getZoomScaleFactor(entry);
        const effScale = (entry.scale || 1.0) * zf;
        const isSelected = (selectedMarkerUid === entry.uid) && isEditable();
        const safeUid = String(entry.uid).replace(/[^a-zA-Z0-9_-]/g, "");
        const dirs = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
        let handlesHtml = "";
        if (isSelected) {
            handlesHtml += '<div class="word-rotate-stem"></div>';
            handlesHtml += '<div class="word-rotate-handle" title="Trascina per ruotare" onmousedown="window._sitacStartRotate(event, \'' + safeUid + '\')" ontouchstart="window._sitacStartRotate(event, \'' + safeUid + '\')" onclick="event.stopPropagation()"></div>';
            dirs.forEach(function(d) {
                handlesHtml += '<div class="word-h word-h-' + d + '" title="Trascina per ridimensionare o stirare" onmousedown="window._sitacStartWordResize(event, \'' + safeUid + '\', \'' + d + '\')" ontouchstart="window._sitacStartWordResize(event, \'' + safeUid + '\', \'' + d + '\')" onclick="event.stopPropagation()"></div>';
            });
        }
        const captionHtml = entry.nota ? '<div class="sitac-caption" style="transform:scale(' + zf.toFixed(4) + ');transform-origin:top center;">' + escapeHtml(entry.nota) + '</div>' : '';
        const html =
            '<div class="sitac-wrapper' + (isSelected ? ' selected-item' : '') + '" onclick="window._sitacSelectMarker(\'' + safeUid + '\', event)" ondblclick="window._sitacOpenMarkerPopup(\'' + safeUid + '\', event)">' +
                '<div class="word-frame">' +
                    handlesHtml +
                    buildSymbolGraphicHtml(entry.sym, entry.stato, effScale, entry.stretchX || 1.0, entry.stretchY || 1.0, entry.rot || 0) +
                '</div>' +
                captionHtml +
            '</div>';

        return L.divIcon({
            className: "sitac-icon",
            html: html,
            iconSize: [84, 52],
            iconAnchor: [42, 26]
        });
    }

    function getMarkerPopupHtml(entry) {
        const app = getApp();
        const ll = entry.marker ? entry.marker.getLatLng() : { lat: app.getCurrentLat(), lng: app.getCurrentLng() };
        const editable = isEditable();
        let html =
            '<div style="min-width:230px; font-size:12px;">' +
                '<b>#' + entry.sym.id + ' - ' + escapeHtml(entry.sym.nome) + '</b><br>' +
                '<span style="font-size:10px; color:#475569;">Stato: ' + (entry.stato === "ACTIVE" ? "Attivo / Effettuata" : "Previsto / Prevista") +
                ' &bull; ' + escapeHtml(entry.autore || "Operatore") + (entry.ora ? ' (' + entry.ora + ')' : '') + '</span><br>' +
                '<span style="font-size:10px; color:#334155;">Coord: ' + ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5) + '</span>';

        if (!editable) {
            if (entry.nota) {
                html += '<div style="margin-top:4px; padding:3px 5px; background:#f1f5f9; border-radius:3px;"><b>Note mappa:</b> ' + escapeHtml(entry.nota) + '</div>';
            }
            if (entry.noteInterne) {
                html += '<div style="margin-top:4px; padding:4px 6px; background:#fefce8; border:1px solid #fde047; border-radius:3px; white-space:pre-wrap;"><b>Note interne:</b><br>' + escapeHtml(entry.noteInterne) + '</div>';
            }
            html += '</div>';
            return html;
        }

        html +=
            '<div class="popup-ctrl">' +
                '<div class="popup-ctrl-row">' +
                    '<label for="pop-note-' + entry.uid + '"><b>Note (visibili sulla mappa):</b></label>' +
                    '<input type="text" id="pop-note-' + entry.uid + '" value="' + escapeHtml(entry.nota || "") + '" placeholder="Testo etichetta sulla mappa...">' +
                '</div>' +
                '<div class="popup-ctrl-row">' +
                    '<label for="pop-internal-' + entry.uid + '"><b>Note interne (visibili solo qui):</b></label>' +
                    '<textarea id="pop-internal-' + entry.uid + '" rows="3" placeholder="Annotazioni operative su più righe...">' + escapeHtml(entry.noteInterne || "") + '</textarea>' +
                '</div>' +
                '<div style="display:flex; gap:4px; margin-top:5px;">' +
                    '<button type="button" class="small-btn" style="flex:1; background:#0369a1; color:#fff;" onclick="window._sitacSaveMarkerNote(\'' + entry.uid + '\')">Applica</button>' +
                    '<button type="button" class="small-btn" style="flex:1; background:#d97706; color:#fff;" onclick="window._sitacToggleMarkerStato(\'' + entry.uid + '\')">Stato</button>' +
                    '<button type="button" class="small-btn" style="background:#b91c1c; color:#fff;" onclick="window._sitacDeleteMarker(\'' + entry.uid + '\')">Elimina</button>' +
                '</div>' +
            '</div>';
        html += '</div>';
        return html;
    }

    function aggiornaIconaMarker(entry) {
        if (!entry || !entry.marker) return;
        entry.marker.setIcon(buildMarkerDivIcon(entry));
        entry.marker.setPopupContent(getMarkerPopupHtml(entry));
    }

    window._sitacSaveMarkerNote = function(uid) {
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry) return;
        const inp = document.getElementById("pop-note-" + uid);
        const intInp = document.getElementById("pop-internal-" + uid);
        if (inp) entry.nota = inp.value.trim();
        if (intInp) entry.noteInterne = intInp.value.trim();
        aggiornaIconaMarker(entry);
        if (entry.marker && entry.marker.getPopup) {
            entry.marker.setPopupContent(getMarkerPopupHtml(entry));
            entry.marker.openPopup();
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Aggiornate note #" + entry.sym.id + ": " + (entry.nota || "(vuota)"));
        }
    };

    window._sitacToggleMarkerStato = function(uid) {
        const app = getApp();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry) return;
        const inp = document.getElementById("pop-note-" + uid);
        const intInp = document.getElementById("pop-internal-" + uid);
        if (inp) entry.nota = inp.value.trim();
        if (intInp) entry.noteInterne = intInp.value.trim();
        entry.stato = (entry.stato === "ACTIVE") ? "PLANNED" : "ACTIVE";
        aggiornaIconaMarker(entry);
        if (entry.marker && entry.marker.getPopup) {
            entry.marker.setPopupContent(getMarkerPopupHtml(entry));
            entry.marker.openPopup();
        }
        if (typeof app.registraLog === "function") {
            app.registraLog("Cambiato stato #" + entry.sym.id + " in " + (entry.stato === "ACTIVE" ? "Effettuata" : "Prevista"));
        }
    };

    window._sitacDeleteMarker = function(uid) {
        if (!isEditable()) return;
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const entry = reg[uid];
        if (!entry) return;
        if (map && entry.marker) map.removeLayer(entry.marker);
        delete reg[uid];
        if (selectedMarkerUid === uid) selectedMarkerUid = null;
        if (typeof app.registraLog === "function") {
            app.registraLog("Rimosso simbolo #" + entry.sym.id);
        }
    };

    function addMarkerFromData(opts) {
        const app = getApp();
        const map = getMap();
        const simboli = getConfig().SIMBOLI || [];
        if (!map || typeof L === "undefined") return null;

        const sym = simboli.find(function(s) { return s.id === Number(opts.symId); }) || simboli[0];
        const uid = opts.uid || ("M-" + Date.now() + "-" + app.nextMarkerCounter());
        const reg = typeof app.getMarkersRegistry === "function" ? app.getMarkersRegistry() : {};
        const editable = isEditable();

        const entry = {
            uid: uid,
            sym: sym,
            stato: opts.stato || "PLANNED",
            nota: opts.nota || "",
            noteInterne: opts.noteInterne || "",
            autore: opts.autore || app.getCurrentOperator() || "Operatore",
            ora: opts.ora || "",
            scale: opts.scale || 1.0,
            stretchX: opts.stretchX || 1.0,
            stretchY: opts.stretchY || 1.0,
            rot: opts.rot || 0,
            baseZoom: opts.baseZoom || map.getZoom(),
            marker: null
        };

        const marker = L.marker(opts.latlng, {
            draggable: editable,
            icon: buildMarkerDivIcon(entry)
        }).addTo(map);

        entry.marker = marker;
        reg[uid] = entry;

        marker.bindPopup(getMarkerPopupHtml(entry), { autoPan: false, closeOnClick: false });
        marker.on("click", function(ev) {
            if (ev && ev.originalEvent) {
                L.DomEvent.stopPropagation(ev.originalEvent);
            }
            selectedMarkerUid = uid;
            aggiornaIconaMarker(entry);
            marker.setPopupContent(getMarkerPopupHtml(entry));
            marker.openPopup();
        });
        marker.on("dblclick", function(ev) {
            if (ev && ev.originalEvent) {
                L.DomEvent.stopPropagation(ev.originalEvent);
                L.DomEvent.preventDefault(ev.originalEvent);
            }
            selectedMarkerUid = uid;
            aggiornaIconaMarker(entry);
            marker.setPopupContent(getMarkerPopupHtml(entry));
            marker.openPopup();
        });
        marker.on("dragend", function() {
            const pos = marker.getLatLng();
            marker.setPopupContent(getMarkerPopupHtml(entry));
            if (typeof app.registraLog === "function") {
                app.registraLog("Spostato #" + sym.id + " a " + pos.lat.toFixed(5) + ", " + pos.lng.toFixed(5));
            }
        });

        if (opts.openPopup) {
            selectedMarkerUid = uid;
            aggiornaIconaMarker(entry);
            marker.openPopup();
        }
        return entry;
    }

    function updateDrawToolButtonsUi() {
        const mapBtn = {
            LINE: "btn-draw-line",
            RECT: "btn-draw-rect",
            CIRCLE: "btn-draw-circle",
            TRIANGLE: "btn-draw-triangle"
        };
        Object.keys(mapBtn).forEach(function(k) {
            const b = document.getElementById(mapBtn[k]);
            if (b) {
                if (activeDrawMode === k) b.classList.add("active");
                else b.classList.remove("active");
            }
        });
        const finishLineBtn = document.getElementById("btn-draw-finish-line");
        if (finishLineBtn) {
            finishLineBtn.style.display = (activeDrawMode === "LINE" && drawPoints.length >= 2) ? "block" : "none";
        }
        const cancelBtn = document.getElementById("btn-draw-cancel");
        if (cancelBtn) cancelBtn.style.display = activeDrawMode ? "block" : "none";
    }

    function finishCurrentLineDraw() {
        if (activeDrawMode !== "LINE") return;
        if (drawPoints.length < 2) {
            return alert("Clicca almeno 2 punti sulla mappa per creare una linea.");
        }
        finalizeDrawnShape("LINE", drawPoints.slice(), 0);
    }

    function startFreeDraw(mode, colorOverride, labelOverride) {
        const app = getApp();
        const map = getMap();
        if (typeof app.getOperatorModeActive === "function" && typeof app.sbloccaModifica === "function") {
            if (!app.getOperatorModeActive() && !app.sbloccaModifica()) return;
        }
        if (typeof app.getCurrentEventId === "function" && typeof app.getCurrentEventPassword === "function" && typeof app.getUnlockedEventIds === "function") {
            const currentEvId = app.getCurrentEventId();
            const currentEvPwd = app.getCurrentEventPassword();
            const unlockedMap = app.getUnlockedEventIds();
            if (currentEvId && currentEvPwd && unlockedMap && !unlockedMap[currentEvId]) {
                if (typeof app.promptUnlockCurrentEvent === "function" && !app.promptUnlockCurrentEvent()) return;
            }
        }
        if (!isEditable() || !map) return;

        cancelActiveDraw();
        clearLineVertexHandles();
        activeDrawMode = mode;
        drawPoints = [];
        const colorEl = document.getElementById("draw-color-input");
        const labelEl = document.getElementById("draw-label-input");
        drawColor = colorOverride || (colorEl ? colorEl.value : "#dc2626");
        drawLabel = labelOverride || (labelEl && labelEl.value.trim() ? labelEl.value.trim() : mode);
        updateDrawToolButtonsUi();

        const hintEl = document.getElementById("draw-hint");
        const msgs = {
            LINE: "LINEA: aggiungi punti sulla mappa, poi premi 'Termina linea' (o Invio / doppio clic).",
            POLYGON: "POLIGONO: clicca sulla mappa per aggiungere vertici, doppio clic per chiudere.",
            RECT: "QUADRATO / RETTANGOLO: clicca il 1° angolo sulla mappa, poi clicca l'angolo opposto.",
            CIRCLE: "CERCHIO: clicca il centro sulla mappa, poi clicca un punto sul bordo per il raggio.",
            TRIANGLE: "TRIANGOLO: clicca 3 vertici sulla mappa per chiudere il triangolo."
        };
        const msg = msgs[mode] || "Clicca sulla mappa per disegnare.";
        if (hintEl) hintEl.innerHTML = "<b>" + escapeHtml(msg) + "</b>";
        if (typeof app.setDiag === "function") {
            app.setDiag(msg, false);
        }
    }

    function cancelActiveDraw() {
        const map = getMap();
        activeDrawMode = null;
        drawPoints = [];
        if (map && drawDraftLayer) {
            map.removeLayer(drawDraftLayer);
            drawDraftLayer = null;
        }
        updateDrawToolButtonsUi();
        const hintEl = document.getElementById("draw-hint");
        if (hintEl) hintEl.textContent = "Seleziona uno strumento sopra per disegnare sulla mappa.";
    }

    function updateDraftGeometry() {
        const map = getMap();
        if (!map || typeof L === "undefined") return;
        if (drawDraftLayer) {
            map.removeLayer(drawDraftLayer);
            drawDraftLayer = null;
        }
        if (drawPoints.length === 1) {
            drawDraftLayer = L.circleMarker(drawPoints[0], { radius: 6, color: drawColor, fillColor: drawColor, fillOpacity: 0.85 }).addTo(map);
        } else if (drawPoints.length >= 2) {
            if (activeDrawMode === "LINE") {
                drawDraftLayer = L.polyline(drawPoints, { color: drawColor, weight: 3.5, dashArray: "6,4" }).addTo(map);
            } else {
                drawDraftLayer = L.polygon(drawPoints, {
                    color: drawColor, weight: 2, dashArray: "5,5", fillColor: drawColor, fillOpacity: 0.2
                }).addTo(map);
            }
        }
        updateDrawToolButtonsUi();
    }

    function handleMapClickForDraw(latlng) {
        const map = getMap();
        if (!activeDrawMode || !isEditable() || !map) return false;
        const pt = [latlng.lat, latlng.lng];

        if (activeDrawMode === "RECT") {
            if (drawPoints.length === 0) {
                drawPoints.push(pt);
                updateDraftGeometry();
            } else {
                const p1 = drawPoints[0];
                const p2 = pt;
                const rectPts = [
                    [p1[0], p1[1]],
                    [p1[0], p2[1]],
                    [p2[0], p2[1]],
                    [p2[0], p1[1]]
                ];
                finalizeDrawnShape("RECT", rectPts, 0);
            }
            return true;
        }

        if (activeDrawMode === "CIRCLE") {
            if (drawPoints.length === 0) {
                drawPoints.push(pt);
                updateDraftGeometry();
            } else {
                const centerPt = drawPoints[0];
                const radMeters = map.distance(centerPt, pt);
                finalizeDrawnShape("CIRCLE", [centerPt], Math.max(10, Math.round(radMeters)));
            }
            return true;
        }

        if (activeDrawMode === "TRIANGLE") {
            drawPoints.push(pt);
            if (drawPoints.length < 3) {
                updateDraftGeometry();
            } else {
                finalizeDrawnShape("TRIANGLE", drawPoints.slice(0, 3), 0);
            }
            return true;
        }

        if (activeDrawMode === "LINE" || activeDrawMode === "POLYGON") {
            drawPoints.push(pt);
            updateDraftGeometry();
            return true;
        }
        return false;
    }

    function finalizeDrawnShape(shapeType, pts, radiusMeters) {
        const app = getApp();
        const labelEl = document.getElementById("draw-label-input");
        const finalNote = (labelEl && labelEl.value.trim()) ? labelEl.value.trim() : drawLabel;
        const col = drawColor;
        cancelActiveDraw();
        if (typeof app.setDiag === "function") {
            app.setDiag("Sistema pronto | Eventi + 4 Scenari + Disegno + GPS", false);
        }

        if (shapeType === "LINE" && pts.length < 2) {
            return alert("Servono almeno 2 punti per tracciare una linea.");
        }
        if ((shapeType === "POLYGON" || shapeType === "TRIANGLE" || shapeType === "RECT") && pts.length < 3) {
            return alert("Servono almeno 3 vertici per chiudere l'area.");
        }

        const num = app.nextPolyCounter();
        addShapeToMap({
            uid: "P-" + Date.now() + "-" + num,
            num: num,
            shapeType: shapeType,
            radius: radiusMeters || 0,
            points: pts,
            color: col,
            nota: finalNote,
            scenarioLabel: shapeType,
            autore: app.getCurrentOperator() || "Operatore",
            ora: new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
            openPopup: true
        });
        if (typeof app.registraLog === "function") {
            app.registraLog("Disegnato (" + shapeType + ") #" + num + ": " + finalNote);
        }
    }

    function formatDistanceMeters(m) {
        if (typeof m !== "number" || !isFinite(m) || m < 0) return "N/D";
        if (m >= 1000) return (m / 1000).toFixed(2) + " km (" + Math.round(m) + " m)";
        return Math.round(m) + " m";
    }

    function computeLine2DLength(points) {
        const map = getMap();
        if (!Array.isArray(points) || points.length < 2) return 0;
        let total = 0;
        for (let i = 1; i < points.length; i++) {
            const pA = points[i - 1];
            const pB = points[i];
            if (map && typeof map.distance === "function") {
                total += map.distance(pA, pB);
            } else if (typeof L !== "undefined" && L.latLng) {
                total += L.latLng(pA[0], pA[1]).distanceTo(L.latLng(pB[0], pB[1]));
            }
        }
        return total;
    }

    function fetchElevationsFromOpenMeteo(points, keys) {
        const lats = points.map(function(pt) { return Number(pt[0]).toFixed(4); }).join(",");
        const lngs = points.map(function(pt) { return Number(pt[1]).toFixed(4); }).join(",");
        const url = "https://api.open-meteo.com/v1/elevation?latitude=" + encodeURIComponent(lats) + "&longitude=" + encodeURIComponent(lngs);
        return fetch(url)
            .then(function(res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.json();
            })
            .then(function(data) {
                const elevs = (data && Array.isArray(data.elevation)) ? data.elevation : null;
                if (!elevs || elevs.length !== keys.length) throw new Error("Risposta quote non valida");
                return keys.map(function(k, idx) {
                    const val = elevs[idx];
                    const elev = (typeof val === "number" && isFinite(val)) ? val : null;
                    if (elev !== null) elevationCache[k] = elev;
                    return elev;
                });
            });
    }

    function fetchElevationsFromOpenElevation(keys) {
        if (Date.now() < openElevationCooldownUntil) {
            return Promise.resolve(keys.map(function(k) {
                return Object.prototype.hasOwnProperty.call(elevationCache, k) ? elevationCache[k] : null;
            }));
        }
        const locationsParam = keys.join("|");
        const url = "https://api.open-elevation.com/api/v1/lookup?locations=" + encodeURIComponent(locationsParam);
        return fetch(url)
            .then(function(res) {
                if (res.status === 429) {
                    openElevationCooldownUntil = Date.now() + 60000;
                    throw new Error("HTTP 429");
                }
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.json();
            })
            .then(function(data) {
                const results = (data && Array.isArray(data.results)) ? data.results : null;
                if (!results || results.length !== keys.length) throw new Error("Risposta quote non valida");
                return keys.map(function(k, idx) {
                    const item = results[idx];
                    const elev = (item && typeof item.elevation === "number" && isFinite(item.elevation))
                        ? item.elevation
                        : null;
                    if (elev !== null) elevationCache[k] = elev;
                    return elev;
                });
            });
    }

    function fetchElevationsForPoints(points) {
        const keys = points.map(function(pt) {
            return Number(pt[0]).toFixed(4) + "," + Number(pt[1]).toFixed(4);
        });
        const allCached = keys.every(function(k) {
            return Object.prototype.hasOwnProperty.call(elevationCache, k) && typeof elevationCache[k] === "number";
        });
        if (allCached) {
            return Promise.resolve(keys.map(function(k) { return elevationCache[k]; }));
        }
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
            return Promise.resolve(keys.map(function(k) {
                return Object.prototype.hasOwnProperty.call(elevationCache, k) ? elevationCache[k] : null;
            }));
        }

        return fetchElevationsFromOpenMeteo(points, keys)
            .catch(function() {
                return fetchElevationsFromOpenElevation(keys);
            })
            .catch(function() {
                return keys.map(function(k) {
                    return Object.prototype.hasOwnProperty.call(elevationCache, k) ? elevationCache[k] : null;
                });
            });
    }

    function computeLineMetricsHtml(p, elevations) {
        const pts = Array.isArray(p.points) ? p.points : [];
        const len2D = computeLine2DLength(pts);
        const hasElev = Array.isArray(elevations) && elevations.length === pts.length;

        let len3D = 0;
        let canCompute3D = hasElev && pts.length >= 2;
        if (canCompute3D) {
            const map = getMap();
            for (let i = 1; i < pts.length; i++) {
                const eA = elevations[i - 1];
                const eB = elevations[i];
                if (typeof eA !== "number" || typeof eB !== "number") {
                    canCompute3D = false;
                    break;
                }
                const seg2D = map
                    ? map.distance(pts[i - 1], pts[i])
                    : L.latLng(pts[i - 1][0], pts[i - 1][1]).distanceTo(L.latLng(pts[i][0], pts[i][1]));
                const dElev = eB - eA;
                len3D += Math.sqrt(seg2D * seg2D + dElev * dElev);
            }
        }

        let quoteStartStr = "N/D";
        let quoteEndStr = "N/D";
        let deltaHStr = "N/D";
        let quoteListStr = "N/D";

        if (hasElev && pts.length > 0) {
            const eFirst = elevations[0];
            const eLast = elevations[elevations.length - 1];
            if (typeof eFirst === "number") quoteStartStr = Math.round(eFirst) + " m s.l.m.";
            if (typeof eLast === "number") quoteEndStr = Math.round(eLast) + " m s.l.m.";
            if (typeof eFirst === "number" && typeof eLast === "number") {
                const dh = Math.round(eLast - eFirst);
                deltaHStr = (dh >= 0 ? "+" : "") + dh + " m";
            }
            const validElevs = elevations.filter(function(v) { return typeof v === "number"; });
            if (validElevs.length > 0) {
                quoteListStr = elevations.map(function(v, idx) {
                    return "P" + (idx + 1) + ": " + (typeof v === "number" ? Math.round(v) + "m" : "N/D");
                }).join(" · ");
            }
        }

        const dist3DStr = canCompute3D ? formatDistanceMeters(len3D) : "N/D";

        return '<div class="line-metrics-box" id="line-metrics-' + p.uid + '">' +
            '<div><b>Lunghezza 2D:</b> ' + escapeHtml(formatDistanceMeters(len2D)) + '</div>' +
            '<div><b>Distanza inclinata 3D (manichette):</b> ' + escapeHtml(dist3DStr) + '</div>' +
            '<div><b>Quota inizio / fine:</b> ' + escapeHtml(quoteStartStr) + ' &rarr; ' + escapeHtml(quoteEndStr) + '</div>' +
            '<div><b>Dislivello (&Delta;h):</b> ' + escapeHtml(deltaHStr) + '</div>' +
            '<div style="font-size:10px; color:#475569; margin-top:2px;"><b>Quote punti:</b> ' + escapeHtml(quoteListStr) + '</div>' +
        '</div>';
    }

    function refreshLinePopupWithElevations(p) {
        if (!p || !p.layer) return;
        const pts = Array.isArray(p.points) ? p.points : [];
        fetchElevationsForPoints(pts).then(function(elevs) {
            p.elevations = elevs;
            if (p.layer && p.layer.setPopupContent) {
                p.layer.setPopupContent(getPolygonPopupContent(p, elevs));
            }
        });
    }

    function clearLineVertexHandles() {
        const map = getMap();
        if (map && Array.isArray(activeLineVertexHandles)) {
            activeLineVertexHandles.forEach(function(h) {
                if (map.hasLayer(h)) map.removeLayer(h);
            });
        }
        activeLineVertexHandles = [];
        activeLineVertexUid = null;
    }

    function showLineVertexHandles(p) {
        const map = getMap();
        clearLineVertexHandles();
        if (!map || !p || p.shapeType !== "LINE" || !isEditable() || !Array.isArray(p.points)) return;
        activeLineVertexUid = p.uid;

        p.points.forEach(function(pt, idx) {
            const handleIcon = L.divIcon({
                className: "sitac-icon",
                html: '<div class="vertex-handle" title="Trascina vertice ' + (idx + 1) + '"></div>',
                iconSize: [14, 14],
                iconAnchor: [7, 7]
            });
            const m = L.marker(pt, {
                draggable: true,
                icon: handleIcon
            }).addTo(map);

            m.on("drag", function(ev) {
                const ll = ev.target.getLatLng();
                p.points[idx] = [ll.lat, ll.lng];
                if (p.layer && typeof p.layer.setLatLngs === "function") {
                    p.layer.setLatLngs(p.points);
                }
            });

            m.on("dragend", function() {
                refreshLinePopupWithElevations(p);
                if (p.layer && p.layer.setPopupContent) {
                    p.layer.setPopupContent(getPolygonPopupContent(p, p.elevations));
                }
                const app = getApp();
                if (typeof app.registraLog === "function") {
                    app.registraLog("Spostato vertice P" + (idx + 1) + " linea #" + p.num);
                }
            });

            activeLineVertexHandles.push(m);
        });
    }

    window._sitacToggleLineVertices = function(uid) {
        const app = getApp();
        const reg = typeof app.getPolygonsRegistry === "function" ? app.getPolygonsRegistry() : {};
        const p = reg[uid];
        if (!p || !isEditable()) return;
        if (activeLineVertexUid === uid) {
            clearLineVertexHandles();
        } else {
            showLineVertexHandles(p);
        }
    };

    function getPolygonPopupContent(p, elevationsOverride) {
        const isLine = (p.shapeType === "LINE");
        const typeNames = {
            LINE: "Linea",
            RECT: "Quadrato / Rettangolo",
            CIRCLE: "Cerchio (" + (p.radius || 0) + " m)",
            TRIANGLE: "Triangolo",
            POLYGON: "Poligono"
        };
        const tLabel = typeNames[p.shapeType || "POLYGON"] || "Elemento";
        let html =
            '<div style="min-width:225px; font-size:12px;">' +
                '<b>' + escapeHtml(tLabel) + ' #' + p.num + '</b><br>' +
                '<span>' + escapeHtml(p.nota || p.scenarioLabel || "Area") + '</span><br>' +
                '<span style="font-size:10px; color:#475569;">Autore: ' + escapeHtml(p.autore || "Operatore") + (p.ora ? ' (' + escapeHtml(p.ora) + ')' : '') + '</span>';

        if (isLine) {
            const elevs = Array.isArray(elevationsOverride) ? elevationsOverride : p.elevations;
            html += computeLineMetricsHtml(p, elevs);
        }

        if (isEditable()) {
            html +=
                '<div class="popup-ctrl">' +
                    '<input type="text" id="poly-note-' + p.uid + '" value="' + escapeHtml(p.nota || "") + '">' +
                    (isLine ? '<button type="button" class="small-btn" style="width:100%; margin-bottom:4px; background:#0f766e; color:#fff;" onclick="window._sitacToggleLineVertices(\'' + p.uid + '\')">' + (activeLineVertexUid === p.uid ? 'Nascondi vertici' : 'Modifica vertici') + '</button>' : '') +
                    '<div style="display:flex; gap:4px;">' +
                        '<button type="button" class="small-btn" style="flex:1; background:#0369a1; color:#fff;" onclick="window._sitacSavePolyNote(\'' + p.uid + '\')">Salva Nota</button>' +
                        '<button type="button" class="small-btn" style="background:#b91c1c; color:#fff;" onclick="window._sitacDeletePoly(\'' + p.uid + '\')">Elimina</button>' +
                    '</div>' +
                '</div>';
        }
        html += '</div>';
        return html;
    }

    window._sitacSavePolyNote = function(uid) {
        const app = getApp();
        const reg = typeof app.getPolygonsRegistry === "function" ? app.getPolygonsRegistry() : {};
        if (!isEditable() || !reg[uid]) return;
        const p = reg[uid];
        const inp = document.getElementById("poly-note-" + uid);
        if (inp) p.nota = inp.value.trim();
        p.layer.setPopupContent(getPolygonPopupContent(p, p.elevations));
        if (typeof app.registraLog === "function") {
            app.registraLog("Aggiornata nota elemento #" + p.num);
        }
    };

    window._sitacDeletePoly = function(uid) {
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getPolygonsRegistry === "function" ? app.getPolygonsRegistry() : {};
        if (!isEditable() || !reg[uid]) return;
        if (activeLineVertexUid === uid) clearLineVertexHandles();
        const p = reg[uid];
        if (map && p.layer) map.removeLayer(p.layer);
        delete reg[uid];
        if (typeof app.registraLog === "function") {
            app.registraLog("Eliminato elemento #" + p.num);
        }
    };

    function addShapeToMap(opts) {
        const app = getApp();
        const map = getMap();
        if (!map || typeof L === "undefined" || !opts.points || opts.points.length === 0) return null;
        const reg = typeof app.getPolygonsRegistry === "function" ? app.getPolygonsRegistry() : {};
        const uid = opts.uid || ("P-" + Date.now() + "-" + app.nextPolyCounter());
        const shapeType = opts.shapeType || "POLYGON";
        const pObj = {
            uid: uid,
            num: opts.num || app.getPolyCounter(),
            shapeType: shapeType,
            radius: opts.radius || 0,
            points: opts.points,
            elevations: null,
            color: opts.color || "#c0392b",
            nota: opts.nota || "",
            scenarioLabel: opts.scenarioLabel || "",
            autore: opts.autore || "Operatore",
            ora: opts.ora || "",
            layer: null
        };

        let layer = null;
        if (shapeType === "LINE") {
            if (pObj.points.length < 2) return null;
            layer = L.polyline(pObj.points, {
                color: pObj.color,
                weight: 3.5
            }).addTo(map);
        } else if (shapeType === "CIRCLE") {
            layer = L.circle(pObj.points[0], {
                radius: pObj.radius || 100,
                color: pObj.color,
                weight: 2.5,
                fillColor: pObj.color,
                fillOpacity: 0.2
            }).addTo(map);
        } else {
            if (pObj.points.length < 3) return null;
            layer = L.polygon(pObj.points, {
                color: pObj.color,
                weight: 2.5,
                fillColor: pObj.color,
                fillOpacity: 0.22
            }).addTo(map);
        }

        pObj.layer = layer;
        reg[uid] = pObj;
        layer.bindPopup(getPolygonPopupContent(pObj));

        if (shapeType === "LINE") {
            layer.on("click", function(ev) {
                if (ev && ev.originalEvent) {
                    L.DomEvent.stopPropagation(ev.originalEvent);
                }
                if (isEditable()) {
                    showLineVertexHandles(pObj);
                }
                layer.setPopupContent(getPolygonPopupContent(pObj, pObj.elevations));
                layer.openPopup();
                refreshLinePopupWithElevations(pObj);
            });
            refreshLinePopupWithElevations(pObj);
        }

        if (opts.openPopup) {
            layer.openPopup();
            if (shapeType === "LINE") {
                if (isEditable()) showLineVertexHandles(pObj);
                refreshLinePopupWithElevations(pObj);
            }
        }
        return pObj;
    }

    function getFreeTextPopupContent(t) {
        let html =
            '<div style="min-width:190px; font-size:12px;">' +
                '<b>Scritta su mappa</b><br>' +
                '<span style="font-size:10px; color:#475569;">' + escapeHtml(t.autore || "Operatore") + (t.ora ? ' (' + escapeHtml(t.ora) + ')' : '') + '</span>';
        if (isEditable()) {
            html +=
                '<div class="popup-ctrl">' +
                    '<input type="text" id="ftxt-val-' + t.uid + '" value="' + escapeHtml(t.text || "") + '">' +
                    '<div style="display:flex; gap:4px;">' +
                        '<button type="button" class="small-btn" style="flex:1; background:#0369a1; color:#fff;" onclick="window._sitacSaveFreeText(\'' + t.uid + '\')">Applica</button>' +
                        '<button type="button" class="small-btn" style="background:#b91c1c; color:#fff;" onclick="window._sitacDeleteFreeText(\'' + t.uid + '\')">Elimina</button>' +
                    '</div>' +
                '</div>';
        }
        html += '</div>';
        return html;
    }

    function buildFreeTextDivIcon(t) {
        return L.divIcon({
            className: "sitac-icon",
            html: '<div class="free-text-badge" style="color:#ffffff; border-color:' + escapeHtml(t.color || "#dc2626") + '; background:' + escapeHtml(t.color || "#dc2626") + ';">' + escapeHtml(t.text || "Testo") + '</div>',
            iconSize: [120, 24],
            iconAnchor: [60, 12]
        });
    }

    window._sitacSaveFreeText = function(uid) {
        const app = getApp();
        const reg = typeof app.getTextLabelsRegistry === "function" ? app.getTextLabelsRegistry() : {};
        if (!isEditable() || !reg[uid]) return;
        const t = reg[uid];
        const inp = document.getElementById("ftxt-val-" + uid);
        if (inp && inp.value.trim()) t.text = inp.value.trim();
        t.marker.setIcon(buildFreeTextDivIcon(t));
        t.marker.setPopupContent(getFreeTextPopupContent(t));
        if (typeof app.registraLog === "function") {
            app.registraLog("Aggiornata scritta: " + t.text);
        }
    };

    window._sitacDeleteFreeText = function(uid) {
        const app = getApp();
        const map = getMap();
        const reg = typeof app.getTextLabelsRegistry === "function" ? app.getTextLabelsRegistry() : {};
        if (!isEditable() || !reg[uid]) return;
        const t = reg[uid];
        if (map && t.marker) map.removeLayer(t.marker);
        delete reg[uid];
        if (typeof app.registraLog === "function") {
            app.registraLog("Rimossa scritta: " + t.text);
        }
    };

    function addFreeTextToMap(opts) {
        const app = getApp();
        const map = getMap();
        if (!map || typeof L === "undefined") return null;
        const reg = typeof app.getTextLabelsRegistry === "function" ? app.getTextLabelsRegistry() : {};
        const uid = opts.uid || ("T-" + Date.now() + "-" + app.nextTextLabelCounter());
        const tObj = {
            uid: uid,
            text: opts.text || "Nota",
            color: opts.color || "#dc2626",
            autore: opts.autore || app.getCurrentOperator() || "Operatore",
            ora: opts.ora || new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }),
            marker: null
        };
        const m = L.marker(opts.latlng, {
            draggable: isEditable(),
            icon: buildFreeTextDivIcon(tObj)
        }).addTo(map);
        tObj.marker = m;
        reg[uid] = tObj;
        m.bindPopup(getFreeTextPopupContent(tObj));
        if (opts.openPopup) m.openPopup();
        return tObj;
    }

    function clearSelectedMarker() {
        selectedMarkerUid = null;
        clearLineVertexHandles();
    }

    function getActiveDrawMode() {
        return activeDrawMode;
    }

    function getDrawPointsCopy() {
        return drawPoints.slice();
    }

    window.SITAC_DISEGNO = {
        populateSubscenarios: populateSubscenarios,
        renderOverlayControls: renderOverlayControls,
        renderSimboli: renderSimboli,
        aggiornaIconaMarker: aggiornaIconaMarker,
        getMarkerPopupHtml: getMarkerPopupHtml,
        getPolygonPopupContent: getPolygonPopupContent,
        getFreeTextPopupContent: getFreeTextPopupContent,
        addMarkerFromData: addMarkerFromData,
        addShapeToMap: addShapeToMap,
        addFreeTextToMap: addFreeTextToMap,
        startFreeDraw: startFreeDraw,
        finishCurrentLineDraw: finishCurrentLineDraw,
        cancelActiveDraw: cancelActiveDraw,
        handleMapClickForDraw: handleMapClickForDraw,
        finalizeDrawnShape: finalizeDrawnShape,
        applyLiveTransformToMarkerDom: applyLiveTransformToMarkerDom,
        clearSelectedMarker: clearSelectedMarker,
        getActiveDrawMode: getActiveDrawMode,
        getDrawPointsCopy: getDrawPointsCopy
    };
})();