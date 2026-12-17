# Fontes de dados

## Fontes oficiais PBH/SUMOB/BHTRANS

| Fonte | URL | Formato | Licença |
|---|---|---|---|
| GTFS estático | https://s3.amazonaws.com/mobilibus-uploads/gtfs/GTFSBHTRANS.zip (publicado em https://dados.pbh.gov.br/dataset/gtfs) | ZIP/CSV | CC-BY (PBH) |
| Conversão de linhas | https://dados.pbh.gov.br/dataset/tempo_real_onibus_-_coordenada (resource `150bddd0-...`, API datastore) | JSON/CSV | CC-BY (PBH) |
| Coordenadas em tempo real | https://temporeal.pbh.gov.br/?param=D (JSON) e ?param=C (CSV) | JSON/CSV/LOG | CC-BY (PBH) |
| Catálogo de dados | https://dados.pbh.gov.br (API CKAN `/api/3/action/...`) | JSON | CC-BY (PBH) |

## Aquisição realizada (2026-12-17)

- `GTFSBHTRANS.zip` (52 MB) obtido do bucket S3 oficial.
- `bhtrans_bdlinha.csv` (2.772 linhas) obtido pela API datastore pública.
- Os arquivos originais, checksums e proveniência ficam em `../BHbusao-work/source-data/` (fora do Git).

### Inventário GTFS (dados reais)

| Arquivo | Registros |
|---|---|
| `routes.txt` | 325 |
| `stops.txt` | 9.925 |
| `trips.txt` | 113.807 |
| `stop_times.txt` | 6.698.135 |
| `shapes.txt` | 259.407 |

### Cobertura e divergências (`scripts/gtfs-process.mjs`)

- 326 rotas GTFS com viagens; 9.926 paradas; 113.808 viagens; 9.829 paradas efetivamente usadas em `stop_times`.
- `bdlinha`: 2.772 entradas; 1.807 correspondem a rotas GTFS; **965 sem correspondência** (ex.: `0100-01`, `1030`, `1120A`) — provável mistura de sublinhas/desativadas/suplementares; investigação registrada como pendente.
- Todas as rotas GTFS possuem correspondência na `bdlinha` (0 sem par).

## Feed de coordenadas

Campos identificados (JSON/CSV): `EV` (código da linha), `HR` (timestamp `yyyyMMddHHmmss`, America/Sao_Paulo), `LT`/`LG` (latitude/longitude, vírgula decimal), `NV` (número de ordem do veículo), `VL` (velocidade), `NL` (código interno da linha), `DG` (direção), `SV` (sentido), `DT` (distância na viagem). O `NL` é convertido pelo arquivo `bdlinha`.

## Limitações conhecidas

- `temporeal.pbh.gov.br` e `portalsumob.pbh.gov.br` retornaram bloqueio WAF/GoCache no ambiente do projeto; a validação real do feed em execução depende de acesso liberado.
- `ckan.pbh.gov.br` retornou HTTP 503 na coleta; os dados foram obtidos via API datastore em `dados.pbh.gov.br` e do S3.
