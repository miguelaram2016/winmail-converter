# Winmail Converter

AzTech Solutions utility for recovering Outlook TNEF attachments in a browser. No uploads, third-party scripts, storage, analytics, dependencies or backend. Original attachment bytes are preserved. The parser follows [MS-OXTNEF](https://learn.microsoft.com/en-us/openspecs/exchange_server_protocols/ms-oxtnef/).

## Run

Requires Python 3 for local hosting or any static HTTP server; Node 22 for tests.

```sh
python3 -m http.server 8080
# visit http://localhost:8080
npm test
```

Import this repository into Vercel as a static/Other project, with no build or install step. Verify the deployment with non-sensitive fixtures before production use. GitHub Actions runs the tests on push and PR.

## Supported scope

Standard TNEF attributes; common MAPI properties including Unicode filenames, binary payloads, subject, text and HTML bodies; checksums, safe unique names, 50 MiB limit, up to 500 files, individual downloads and uncompressed ZIP. HTML is not previewed or executed by the app. This is not a malware scanner. Opening downloaded HTML or other files can execute active content or load remote resources.

## Preview release

Includes batch conversion (20 inputs, 50 MiB per file, 100 MiB total), image thumbnails and enlarged raster previews, text/source previews, and compressed RTF recovery (LZFu/MELA, limited to 8 MiB per message). RTF is downloadable in its original decoded form; the plain-text preview is best effort and does not reproduce layout or embedded objects.

## Known limitations

Initial implementation, not a full MAPI/TNEF implementation: OLE, embedded messages, and some legacy code pages are not decoded. Unrecognized MAPI property types may prevent subsequent properties within the same attribute from being read; a warning is returned. Strict checksum validation rejects damaged input. No real-world Outlook fixture has been tested yet. Test files are synthetic and contain no client data. ZIP is stored without compression. Browser compatibility and production hosting are not yet verified. No license has been selected.
