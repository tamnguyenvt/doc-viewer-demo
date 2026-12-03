# Features

## Unified Document Viewer

- [DOCVIEWER Story 1](spec-doc-viewer.md#docviewer-story-1---search-every-document-of-a-vehicle-by-its-vin-priority-p1): Search every document of a vehicle by its VIN, across the Sales and Service systems at once
- [DOCVIEWER Story 2](spec-doc-viewer.md#docviewer-story-2---keep-answering-when-a-source-system-fails-priority-p1): Answer with what is available when a source system fails
- [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-system-priority-p2): Serve the last known documents of a source system that is down, for 10 minutes after they were fetched
- [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-system-fared-priority-p3): Record and count every search and each source system's outcome
- [DOCVIEWER Story 5](spec-doc-viewer.md#docviewer-story-5---try-every-search-from-its-published-contract-priority-p3): Published API contract with ready command-line examples
- [DOCVIEWER Story 6](spec-doc-viewer.md#docviewer-story-6---ask-a-source-system-once-for-searches-of-the-same-vin-at-the-same-time-priority-p2): Ask each source system once for searches of the same VIN at the same time
- [DOCVIEWER Story 7](spec-doc-viewer.md#docviewer-story-7---rest-a-source-system-that-keeps-failing-priority-p2): Stop asking a source system that keeps failing for a while, so it can recover
