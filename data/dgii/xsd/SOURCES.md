# Official DGII XSD files (unmodified)

Downloaded 2026-12-01 from the DGII page
https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Paginas/documentacionSobreE-CF.aspx
(section "Documentación Técnica (XSD)"). Files are stored byte-for-byte as served. Do not edit them.

| File | URL | DGII "Modificado" date | Bytes | SHA-256 |
|---|---|---|---|---|
| `e-CF 31 v.1.0.xsd` | https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Documentacin%20sobre%20eCF/Documentaci%C3%B3n%20T%C3%A9cnica%20(XSD)/e-CF%2031%20v.1.0.xsd | 16/10/2025 | 123019 | `6f2909a93d84919518d2ae3c77fead4b35c3e8c95996b8af67b0040c2e2be298` |
| `e-CF 32 v.1.0.xsd` | https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Documentacin%20sobre%20eCF/Documentaci%C3%B3n%20T%C3%A9cnica%20(XSD)/e-CF%2032%20v.1.0.xsd | 16/10/2025 | 122998 | `151676df03c61335b4ac1eca97f99395488d57ea92793b49353602871e651f3c` |
| `RFCE 32 v.1.0.xsd` | https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Documentacin%20sobre%20eCF/Documentaci%C3%B3n%20T%C3%A9cnica%20(XSD)/RFCE%2032%20v.1.0.xsd | 20/06/2023 | 15325 | `6aad535875661b05eef072963295202fc94b3b320b257791feb8d3c39a5f8ee6` |

## Known defect in `e-CF 31 v.1.0.xsd`

Line 476 declares `<xs:simpleType name=" IndicadorServicioTodoIncluidoType">` with a leading space.
libxml2 (used by `xmllint-wasm`) rejects the schema because the reference at line 18 does not resolve.
The validator in `packages/core` must normalize this at load time (trim whitespace inside `name="..."`)
and keep the original file untouched. A test must assert that the original file still has the defect,
so the normalization is never silently dropped or applied to the wrong place.
