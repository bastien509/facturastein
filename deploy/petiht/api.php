<?php
// Facturastein: forwards /facturastein/api/* on petiht.com to the Node server (apps/web/server). No logic, no storage.
// Config lives OUTSIDE the web root and the repo: <public_html>/../facturastein-proxy-config.php returning
//   ['upstream' => 'https://host/path', 'secret' => '<same value as PROXY_SECRET on the Node server>']
declare(strict_types=1);

function fail(int $code, string $msg): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => $msg], JSON_UNESCAPED_UNICODE);
    exit;
}

$cfg = @include dirname(__DIR__, 2) . '/facturastein-proxy-config.php';
if (!is_array($cfg) || empty($cfg['upstream']) || empty($cfg['secret'])) fail(503, 'Servicio no configurado.');

$routes = ['health' => 'GET', 'issue' => 'POST', 'verify' => 'POST', 'transcribe' => 'POST'];
$p = (string)($_GET['p'] ?? '');
if (!isset($routes[$p])) fail(404, 'No encontrado.');
if ($_SERVER['REQUEST_METHOD'] !== $routes[$p]) fail(405, 'Método no permitido.');

$headers = [
    'X-Facturastein-Proxy: ' . $cfg['secret'],
    'X-Forwarded-For: ' . ($_SERVER['REMOTE_ADDR'] ?? ''),
];
$ch = curl_init(rtrim((string)$cfg['upstream'], '/') . '/api/' . $p);
$opts = [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => false, CURLOPT_TIMEOUT => 90, CURLOPT_CONNECTTIMEOUT => 10];
if ($routes[$p] === 'POST') {
    $type = (string)($_SERVER['CONTENT_TYPE'] ?? 'application/json');
    if (!preg_match('#^(application/json|audio/[a-z0-9.+-]+)(;.*)?$#i', $type)) fail(415, 'Formato no soportado.');
    $body = file_get_contents('php://input', false, null, 0, 1_200_000); // server caps are 4 KB text, 1 MB audio
    $headers[] = 'Content-Type: ' . $type;
    $opts[CURLOPT_POST] = true;
    $opts[CURLOPT_POSTFIELDS] = $body === false ? '' : $body;
}
$opts[CURLOPT_HTTPHEADER] = $headers;
curl_setopt_array($ch, $opts);
$out = curl_exec($ch);
$code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
curl_close($ch);
if ($out === false || $code === 0) fail(502, 'El servidor de facturas no responde. Intente de nuevo en un momento.');

http_response_code($code);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
echo $out;
