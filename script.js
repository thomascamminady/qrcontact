// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const QR_SIZE = 280;
const STORAGE_KEY = "qrcontact:v1";

// Byte-mode capacity of a version-40 QR code per error-correction level.
const MAX_BYTES = { L: 2953, M: 2331, Q: 1663, H: 1273 };
const EC_RECOVERY = { L: "7%", M: "15%", Q: "25%", H: "30%" };

// Contact fields that end up in the vCard (and are persisted / cleared).
const CONTACT_FIELDS = [
    "firstName",
    "lastName",
    "organization",
    "position",
    "phone",
    "workPhone",
    "homePhone",
    "email",
    "email2",
    "website",
    "street",
    "city",
    "zip",
    "region",
    "country",
    "addrType",
    "birthday",
    "note",
];

// Settings that are persisted alongside the contact.
const SETTING_FIELDS = [
    "ctaText",
    "showNameToggle",
    "ecLevel",
    "quietZone",
    "qrShape",
    "dotStyle",
    "cornerSquareStyle",
    "cornerDotStyle",
    "bgRound",
    "cardCorners",
    "cardFont",
    "titleScale",
    "nameScale",
    "textWeight",
    "textItalic",
    "textUpper",
    "textColorOn",
    "textColor",
    "colorMain",
    "gradientType",
    "colorGradient",
    "gradientRotation",
    "colorCorner",
    "colorBg",
    "bgTransparent",
    "logoSize",
    "resolutionScale",
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const val = (id) => $(id).value.trim();

let logoDataUrl = "";
let currentFrame = "simple";

const qrCode = new QRCodeStyling({
    width: QR_SIZE,
    height: QR_SIZE,
    type: "svg",
    data: "",
    image: "",
    margin: 12,
    qrOptions: { mode: "Byte", errorCorrectionLevel: "M" },
    dotsOptions: { color: "#333333", type: "square" },
    backgroundOptions: { color: "#ffffff" },
    imageOptions: {
        crossOrigin: "anonymous",
        margin: 6,
        imageSize: 0.35,
        hideBackgroundDots: true,
    },
    cornersSquareOptions: { type: "square", color: "#333333" },
});

// ---------------------------------------------------------------------------
// vCard generation
// ---------------------------------------------------------------------------

/** Escape a vCard TEXT value (RFC 6350 §3.4 / RFC 2426 §4). */
function esc(value) {
    return value
        .replace(/\\/g, "\\\\")
        .replace(/\r\n|\r|\n/g, "\\n")
        .replace(/,/g, "\\,")
        .replace(/;/g, "\\;");
}

/** Add a scheme to bare domains so scanners render a tappable link. */
function normalizeUrl(url) {
    if (!url) return "";
    return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

/** Build the vCard 3.0 payload. Lines are joined with `eol`. */
function getVCardData(eol = "\n") {
    const fn = val("firstName");
    const ln = val("lastName");
    const org = val("organization");
    const fullName = [fn, ln].filter(Boolean).join(" ");

    const lines = ["BEGIN:VCARD", "VERSION:3.0"];
    lines.push(`N:${esc(ln)};${esc(fn)};;;`);
    // FN is mandatory; fall back to the organization for company cards.
    lines.push(`FN:${esc(fullName || org)}`);
    if (org) lines.push(`ORG:${esc(org)}`);
    if (val("position")) lines.push(`TITLE:${esc(val("position"))}`);
    if (val("phone")) lines.push(`TEL;TYPE=CELL:${val("phone")}`);
    if (val("workPhone")) lines.push(`TEL;TYPE=WORK,VOICE:${val("workPhone")}`);
    if (val("homePhone")) lines.push(`TEL;TYPE=HOME,VOICE:${val("homePhone")}`);
    if (val("email")) lines.push(`EMAIL;TYPE=INTERNET:${val("email")}`);
    if (val("email2")) lines.push(`EMAIL;TYPE=INTERNET:${val("email2")}`);
    if (val("website")) lines.push(`URL:${normalizeUrl(val("website"))}`);

    const adr = ["street", "city", "region", "zip", "country"].map(val);
    if (adr.some(Boolean)) {
        const [street, city, region, zip, country] = adr.map(esc);
        lines.push(
            `ADR;TYPE=${val("addrType")}:;;${street};${city};${region};${zip};${country}`
        );
    }
    if (val("birthday")) lines.push(`BDAY:${val("birthday")}`);
    if (val("note")) lines.push(`NOTE:${esc(val("note"))}`);

    lines.push("END:VCARD");
    return lines.join(eol);
}

/**
 * qr-code-styling's default encoder truncates every char to its low byte,
 * which breaks anything outside Latin-1 (and Latin-1 itself is not what
 * scanners expect). Encode to UTF-8 ourselves and hand over a byte string.
 */
function toUtf8ByteString(text) {
    const bytes = new TextEncoder().encode(text);
    let out = "";
    for (const b of bytes) out += String.fromCharCode(b);
    return out;
}

function hasContactData() {
    return CONTACT_FIELDS.some(
        (id) => id !== "addrType" && val(id) !== ""
    );
}

// ---------------------------------------------------------------------------
// Scannability helpers
// ---------------------------------------------------------------------------

function luminance(hex) {
    const n = parseInt(hex.slice(1), 16);
    const channel = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const r = channel((n >> 16) & 255);
    const g = channel((n >> 8) & 255);
    const b = channel(n & 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
}

function effectiveEcLevel() {
    const choice = $("ecLevel").value;
    if (choice !== "auto") return choice;
    return logoDataUrl ? "H" : "M";
}

function renderStatus(items) {
    const box = $("qrStatus");
    box.replaceChildren(
        ...items.map(({ kind, text }) => {
            const p = document.createElement("p");
            p.className = `status-${kind}`;
            p.textContent = text;
            return p;
        })
    );
}

// ---------------------------------------------------------------------------
// Main update
// ---------------------------------------------------------------------------

function updateQR() {
    const colorMain = $("colorMain").value;
    const colorBgInput = $("colorBg");
    const isTransparent = $("bgTransparent").checked;

    colorBgInput.disabled = isTransparent;
    colorBgInput.style.opacity = isTransparent ? "0.5" : "1";
    colorBgInput.style.cursor = isTransparent ? "not-allowed" : "pointer";

    const colorBg = isTransparent ? "transparent" : colorBgInput.value;
    const colorCorner = $("colorCorner").value;
    const gradientType = $("gradientType").value;
    const colorGradient = $("colorGradient").value;
    const gradientRotation = parseInt($("gradientRotation").value, 10) || 0;
    const bgRound = parseFloat($("bgRound").value) || 0;
    const quietZone = parseInt($("quietZone").value, 10) || 0;
    const logoSize = parseFloat($("logoSize").value) || 0.35;
    const ecLevel = effectiveEcLevel();

    $("quietZoneValue").textContent = `${quietZone}px`;
    $("logoSizeValue").textContent = `${Math.round(logoSize * 100)}%`;
    $("gradientRotationValue").textContent = `${gradientRotation}°`;
    $("bgRoundValue").textContent = `${Math.round(bgRound * 100)}%`;
    for (const id of ["colorGradient", "gradientRotation"]) {
        $(id).closest(".setting-row").hidden = gradientType === "none";
    }
    $("gradientRotation").closest(".setting-row").hidden = gradientType !== "linear";
    applyCardStyle();

    // Text UI
    const fullName = [val("firstName"), val("lastName")].filter(Boolean).join(" ");
    const previewName = $("previewNameText");
    previewName.textContent = fullName || val("organization") || "Your Name";
    previewName.style.display = $("showNameToggle").checked ? "block" : "none";
    $("previewCTA").textContent = val("ctaText");
    $("previewCTA").style.display = val("ctaText") ? "" : "none";

    // Payload + capacity check
    const hasData = hasContactData();
    const payload = toUtf8ByteString(getVCardData());
    const status = [];

    if (payload.length > MAX_BYTES[ecLevel]) {
        status.push({
            kind: "error",
            text:
                `Too much data: ${payload.length} bytes, but level ${ecLevel} holds at most ` +
                `${MAX_BYTES[ecLevel]}. Shorten the note/address or lower error correction.`,
        });
        renderStatus(status);
        return;
    }

    try {
        qrCode.update({
            data: payload,
            margin: quietZone,
            qrOptions: { mode: "Byte", errorCorrectionLevel: ecLevel },
            image: logoDataUrl,
            imageOptions: { imageSize: logoSize },
            // If no data, hide the dots but keep the finder patterns visible.
            // A gradient is always passed (a flat one when disabled) because
            // update() deep-merges and cannot unset a previous gradient.
            shape: $("qrShape").value,
            dotsOptions: {
                type: $("dotStyle").value,
                gradient: {
                    type: gradientType === "radial" ? "radial" : "linear",
                    rotation: (gradientRotation * Math.PI) / 180,
                    colorStops: [
                        { offset: 0, color: hasData ? colorMain : "transparent" },
                        {
                            offset: 1,
                            color: !hasData
                                ? "transparent"
                                : gradientType === "none"
                                  ? colorMain
                                  : colorGradient,
                        },
                    ],
                },
            },
            backgroundOptions: { color: colorBg, round: bgRound },
            cornersSquareOptions: { color: colorCorner, type: $("cornerSquareStyle").value },
            cornersDotOptions: { color: colorCorner, type: $("cornerDotStyle").value },
        });
    } catch (err) {
        renderStatus([{ kind: "error", text: `Could not build QR code: ${err}` }]);
        return;
    }

    if (!hasData) {
        renderStatus([]);
        persist();
        return;
    }

    // Report size; module count lives on the library's internal QR model.
    const modules = qrCode._qr?.getModuleCount?.();
    const version = modules ? (modules - 17) / 4 : "?";
    status.push({
        kind: "info",
        text:
            `${payload.length} bytes · version ${version}` +
            (modules ? ` (${modules}×${modules})` : "") +
            ` · error correction ${ecLevel} (${EC_RECOVERY[ecLevel]})`,
    });

    if (modules && modules > 73) {
        status.push({
            kind: "warn",
            text: "Dense code: print it at least ~3 cm wide or remove optional fields.",
        });
    }
    if (logoDataUrl && (ecLevel === "L" || ecLevel === "M")) {
        status.push({
            kind: "warn",
            text: `A logo covers part of the code; level ${ecLevel} may not recover it. Use Q or H.`,
        });
    }
    if (!isTransparent) {
        const fgColors = [colorMain, colorCorner];
        if (gradientType !== "none") fgColors.push(colorGradient);
        const ratio = Math.min(...fgColors.map((c) => contrastRatio(c, colorBg)));
        if (ratio < 4) {
            status.push({
                kind: "warn",
                text: `Low contrast (${ratio.toFixed(1)}:1). Many scanners need a strong dark/light difference.`,
            });
        }
        if (fgColors.some((c) => luminance(c) > luminance(colorBg))) {
            status.push({
                kind: "warn",
                text: "Inverted colors (light code on dark background) are not supported by some scanners.",
            });
        }
    } else {
        status.push({
            kind: "info",
            text: "Transparent background: make sure the surface it is placed on is light.",
        });
    }
    if ($("qrShape").value === "circle") {
        status.push({
            kind: "info",
            text: "Circle shape adds decorative dots around the code; test-scan before printing.",
        });
    }
    if (quietZone === 0 && currentFrame !== "simple") {
        status.push({
            kind: "warn",
            text: "No quiet zone: add some margin so the frame does not touch the code.",
        });
    }

    renderStatus(status);
    persist();
}

// ---------------------------------------------------------------------------
// Persistence (per-browser convenience only)
// ---------------------------------------------------------------------------

function fieldValue(id) {
    const el = $(id);
    return el.type === "checkbox" ? el.checked : el.value;
}

function setFieldValue(id, value) {
    const el = $(id);
    if (!el || value === undefined) return;
    if (el.type === "checkbox") el.checked = Boolean(value);
    else el.value = value;
}

function persist() {
    try {
        const data = { frame: currentFrame };
        for (const id of [...CONTACT_FIELDS, ...SETTING_FIELDS]) {
            data[id] = fieldValue(id);
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
        /* storage unavailable: ignore */
    }
}

function restore() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const data = JSON.parse(raw);
        for (const id of [...CONTACT_FIELDS, ...SETTING_FIELDS]) {
            setFieldValue(id, data[id]);
        }
        if (data.frame) selectFrame(data.frame);
    } catch {
        /* corrupt or unavailable storage: start fresh */
    }
}

// ---------------------------------------------------------------------------
// vCard import
// ---------------------------------------------------------------------------

function unescapeText(value) {
    return value.replace(/\\([\\,;nN])/g, (_, c) =>
        c === "n" || c === "N" ? "\n" : c
    );
}

/** Split on `sep` while honoring backslash escapes. */
function splitEscaped(value, sep) {
    const parts = [];
    let cur = "";
    for (let i = 0; i < value.length; i++) {
        const c = value[i];
        if (c === "\\" && i + 1 < value.length) {
            cur += c + value[++i];
        } else if (c === sep) {
            parts.push(cur);
            cur = "";
        } else {
            cur += c;
        }
    }
    parts.push(cur);
    return parts.map(unescapeText);
}

function parseVCard(text) {
    // Unfold continuation lines (RFC 6350 §3.2).
    const lines = text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
    const end = lines.findIndex((l) => /^END:VCARD/i.test(l));
    const props = [];
    for (const line of lines.slice(0, end === -1 ? undefined : end)) {
        const colon = line.indexOf(":");
        if (colon < 0) continue;
        const [nameWithGroup, ...params] = line.slice(0, colon).split(";");
        const name = nameWithGroup.split(".").pop().toUpperCase();
        const types = params
            .join(";")
            .toUpperCase()
            .replace(/TYPE=/g, "")
            .split(/[;,]/);
        props.push({ name, types, value: line.slice(colon + 1) });
    }
    return props;
}

function importVCard(text) {
    const props = parseVCard(text);
    if (!props.some((p) => p.name === "BEGIN")) {
        alert("This file does not look like a vCard.");
        return;
    }
    for (const id of CONTACT_FIELDS) setFieldValue(id, id === "addrType" ? "WORK" : "");

    const first = (name) => props.find((p) => p.name === name);
    const all = (name) => props.filter((p) => p.name === name);

    const n = first("N");
    if (n) {
        const [last = "", given = ""] = splitEscaped(n.value, ";");
        setFieldValue("lastName", last);
        setFieldValue("firstName", given);
    } else if (first("FN")) {
        const [given, ...rest] = unescapeText(first("FN").value).split(" ");
        setFieldValue("firstName", given);
        setFieldValue("lastName", rest.join(" "));
    }
    if (first("ORG")) setFieldValue("organization", splitEscaped(first("ORG").value, ";")[0]);
    if (first("TITLE")) setFieldValue("position", unescapeText(first("TITLE").value));

    const phones = all("TEL");
    const pick = (pred) => phones.find(pred);
    const cell = pick((p) => p.types.includes("CELL")) ?? null;
    const work = pick((p) => p.types.includes("WORK") && p !== cell) ?? null;
    const home = pick((p) => p.types.includes("HOME") && p !== cell && p !== work) ?? null;
    const used = new Set([cell, work, home]);
    const rest = phones.filter((p) => !used.has(p));
    setFieldValue("phone", (cell ?? rest.shift())?.value.replace(/^tel:/i, "") ?? "");
    setFieldValue("workPhone", (work ?? rest.shift())?.value.replace(/^tel:/i, "") ?? "");
    setFieldValue("homePhone", (home ?? rest.shift())?.value.replace(/^tel:/i, "") ?? "");

    const emails = all("EMAIL");
    setFieldValue("email", emails[0]?.value ?? "");
    setFieldValue("email2", emails[1]?.value ?? "");
    if (first("URL")) setFieldValue("website", unescapeText(first("URL").value));

    const adr = first("ADR");
    if (adr) {
        const [, , street = "", city = "", region = "", zip = "", country = ""] =
            splitEscaped(adr.value, ";");
        setFieldValue("street", street);
        setFieldValue("city", city);
        setFieldValue("region", region);
        setFieldValue("zip", zip);
        setFieldValue("country", country);
        setFieldValue("addrType", adr.types.includes("HOME") ? "HOME" : "WORK");
    }
    const bday = first("BDAY")?.value.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
    if (bday) setFieldValue("birthday", `${bday[1]}-${bday[2]}-${bday[3]}`);
    if (first("NOTE")) setFieldValue("note", unescapeText(first("NOTE").value));

    updateQR();
}

// ---------------------------------------------------------------------------
// UI wiring
// ---------------------------------------------------------------------------

function selectFrame(frame) {
    const btn = document.querySelector(`.frame-btn[data-frame="${frame}"]`);
    if (!btn) return;
    document.querySelectorAll(".frame-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    $("printArea").className = `capture-container frame-${frame}`;
    currentFrame = frame;
}

/** Optional overrides of the frame's own corner radius and font. */
function applyCardStyle() {
    const card = $("printArea");
    const corners = $("cardCorners").value;
    const font = $("cardFont").value;
    card.style.borderRadius = corners === "default" ? "" : corners;
    card.style.fontFamily = font === "default" ? "" : font;
    card.querySelectorAll("h3, p, div").forEach((el) => {
        el.style.fontFamily = font === "default" ? "" : "inherit";
    });

    // Weight, style, case and color for the title and name. Color uses
    // !important because some frames (e.g. Terminal) force their own color.
    const weight = $("textWeight").value;
    const colorOn = $("textColorOn").checked;
    $("textColor").disabled = !colorOn;
    $("textColor").style.opacity = colorOn ? "1" : "0.5";
    for (const el of [$("previewCTA"), $("previewNameText")]) {
        el.style.fontWeight = weight === "default" ? "" : weight;
        el.style.fontStyle = $("textItalic").checked ? "italic" : "";
        el.style.textTransform = $("textUpper").checked ? "uppercase" : "";
        if (colorOn) el.style.setProperty("color", $("textColor").value, "important");
        else el.style.removeProperty("color");
    }

    // Scale relative to the active frame's own size: reset, measure, scale.
    const scales = [
        ["previewCTA", "titleScale"],
        ["previewNameText", "nameScale"],
    ];
    for (const [target, control] of scales) {
        const el = $(target);
        const factor = parseFloat($(control).value) || 1;
        $(`${control}Value`).textContent = `${Math.round(factor * 100)}%`;
        el.style.fontSize = "";
        if (factor !== 1) {
            const base = parseFloat(getComputedStyle(el).fontSize);
            el.style.fontSize = `${(base * factor).toFixed(1)}px`;
        }
    }
}


function fileBaseName() {
    const name = [val("firstName"), val("lastName")].filter(Boolean).join("-") ||
        val("organization") ||
        "contact";
    return name.replace(/[\\/:*?"<>|\s]+/g, "-");
}

function triggerDownload(href, filename) {
    const link = document.createElement("a");
    link.href = href;
    link.download = filename;
    link.click();
}

document.addEventListener("DOMContentLoaded", () => {
    $("year").textContent = String(new Date().getFullYear());

    // Placeholder-only inputs need an accessible name.
    document.querySelectorAll("input[placeholder], textarea[placeholder]").forEach((el) => {
        if (!el.hasAttribute("aria-label")) el.setAttribute("aria-label", el.placeholder);
    });

    restore();
    qrCode.append($("canvas"));
    updateQR();

    document.querySelectorAll("input, select, textarea").forEach((el) => {
        if (el.type !== "file") el.addEventListener("input", updateQR);
    });

    document.querySelectorAll(".frame-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            selectFrame(btn.dataset.frame);
            updateQR();
        });
    });

    $("logoInput").addEventListener("change", (event) => {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            logoDataUrl = String(e.target.result);
            updateQR();
        };
        reader.readAsDataURL(file);
    });

    $("logoRemove").addEventListener("click", () => {
        logoDataUrl = "";
        $("logoInput").value = "";
        updateQR();
    });

    $("vcfImport").addEventListener("change", async (event) => {
        const file = event.target.files[0];
        if (!file) return;
        importVCard(await file.text());
        event.target.value = "";
    });

    $("clearBtn").addEventListener("click", () => {
        if (!confirm("Clear all contact fields?")) return;
        for (const id of CONTACT_FIELDS) setFieldValue(id, id === "addrType" ? "WORK" : "");
        updateQR();
    });

    $("downloadVcfBtn").addEventListener("click", () => {
        // RFC 6350 requires CRLF line endings in files.
        const blob = new Blob([getVCardData("\r\n") + "\r\n"], {
            type: "text/vcard;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        triggerDownload(url, `${fileBaseName()}.vcf`);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    $("downloadSvgBtn").addEventListener("click", () => {
        qrCode.download({ name: `${fileBaseName()}-qr`, extension: "svg" });
    });

    $("downloadBtn").addEventListener("click", () => {
        const scale = parseInt($("resolutionScale").value, 10) || 2;
        html2canvas($("printArea"), { backgroundColor: null, scale }).then((canvas) => {
            triggerDownload(canvas.toDataURL("image/png"), `${fileBaseName()}-vcard.png`);
        });
    });

    $("printBtn").addEventListener("click", () => window.print());

    $("settingsHeader").addEventListener("click", () => {
        $("settingsContent").classList.toggle("collapsed");
        $("settingsHeader").classList.toggle("collapsed");
    });
});
