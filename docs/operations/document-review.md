# Form 4 document review

## Preview and review

Open **Documents** and choose **Preview** on a certificate. Each version uses its own private file. Administrators and the client who owns the document can view the original and its latest reviewed text. Use **Next**, **Previous** and **Zoom in** to inspect a page. The download always returns the original file.

PDFs open one page at a time. The reader uses the embedded text when present. **Read English scan** runs English recognition locally in the browser for the selected page. It loads the language and worker files from the portal. This button does not submit the document to an AI provider. Scans in other languages, handwriting, small type, faint seals and complex tables require manual checking. PDF support depends on the browser and document. A protected or unsupported file may require a manual download or a clearer copy.

1. Compare the page text with the source. Correct any extraction mistakes. The text limit is 24,000 characters per page. A warning appears if extraction reaches the limit.
2. As an administrator, confirm the text and use **Save checked text** while the document is pending. Only reviewed text is retained. A reviewer can also type a manual transcription. Clients can see saved text and review reasons.
3. If a page cannot be checked, choose **Needs manual review**, give a reason and use **Flag for review**. Approval is blocked until someone reviews and saves a corrected reading for that page. Use **Request changes** with a note when a new file is needed.
4. Compare the validity fields with the original and confirm the date checkbox before approval. If a printed date differs, request a corrected version. No date is inferred from the document type or the application for renewal.

## Storage and access

Original downloads, private text, AI analysis and final approval check the stored bytes against the recorded checksum. A missing or changed object must be investigated. Recover the matching version from private backups. Do not replace a recorded checksum to bypass a mismatch.

The latest page reading has a version. A concurrent or out-of-date save returns HTTP 409. Reopen the preview and reconcile the current copy before saving. Prior versions stay in private object storage with their metadata in `private_evidence_files` under `statutory_text`. Include `.txt` copies alongside documents in storage, backups and retention controls. Page content is excluded from the audit entry. The audit records the actor, document, page and action.

## Deployment

Install the lockfile dependencies including development dependencies at build time. Build the frontend before starting the Node server. Deploy the static worker scripts and language data in `frontend/dist/document-tools` alongside the JS bundles. The production server allows WebAssembly only for the OCR worker. Keep that route same-origin when using a reverse proxy.

The preview uses [PDF.js](https://mozilla.github.io/pdf.js/) and the [local Tesseract.js worker](https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md). The [staging rehearsal](staging-acceptance.md) exercises reviewed documents and private access. The local browser run blocks external network requests and checks pagination, recognition, manual review, authorization and layout.
