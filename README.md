# vCard QR Code Generator

Create a styled QR code that saves your contact details to a phone in one scan.
Everything runs in the browser: your contact data is never uploaded anywhere.

**Live:** <https://camminady.dev/qrcontact/>

![Screenshot of the vCard QR Code Generator](docs/screenshot.png)

## Features

- **Contact fields:** name, organization, job title, mobile, work and home phone, two
  emails, website, address (work or home), birthday and a note.
- **Correct encoding:** produces a vCard 3.0 with proper escaping and UTF-8, so umlauts,
  accents and non-Latin scripts come out right on the scanning phone.
- **Scannability controls:** error correction (Auto, L, M, Q, H), quiet zone, and live
  feedback on payload size, QR version, contrast, inverted colors and capacity limits.
- **Styling:** square or circular QR shape, six dot styles, separate styles and color for
  the corner "eyes", linear or radial gradients, rounded background, logo upload with
  adjustable size, and 23 frames with custom call-to-action text, corners and font.
- **Export:** the framed card as PNG (up to 8× resolution), the bare QR code as SVG for
  print, the contact as a `.vcf` file, or print directly.
- **Import:** load an existing `.vcf` to start from.
- **Remembers your input** in your browser's local storage (nothing is sent to a server).

## Choosing an error correction level

| Level | Recoverable damage | Use when |
| ----- | ------------------ | -------- |
| L | ~7% | Clean screens, maximum data |
| M | ~15% | Default; good balance of density and robustness |
| Q | ~25% | Printed items that may get scratched or dirty |
| H | ~30% | A logo covers the center, or harsh conditions (e.g. luggage tags) |

Higher levels make the pattern denser, so print the code larger. *Auto* uses M,
or H once a logo is added.

## Printing tips

- Print dark on light (black on white is safest) and at least ~3 cm wide.
- Keep a quiet zone (blank margin) around the code.
- Leave out fields you don't need: less data gives a coarser, easier-to-scan code.
- Always test-scan the printout with both an iPhone and an Android phone.
- For lost-and-found tags, skip your home address and also print your phone number as
  plain text for people who won't scan.

## Running locally

It is a static site with no build step:

```sh
git clone https://github.com/thomascamminady/qrcontact.git
cd qrcontact
open index.html   # or: python3 -m http.server
```

## Privacy

- Contact data stays in your browser (local storage only).
- Page views are counted anonymously and without cookies via
  [GoatCounter](https://www.goatcounter.com/).

## Built with

[qr-code-styling](https://qr-code-styling.com/),
[html2canvas](https://html2canvas.hertzen.com/) and
[Font Awesome](https://fontawesome.com/).
