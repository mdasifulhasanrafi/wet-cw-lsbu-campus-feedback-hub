<?php
/**
 * lib/response.php — shared JSON response helpers.
 * Every API response uses the same envelope:
 *   success: {"ok": true,  "data": ...}
 *   failure: {"ok": false, "error": "message"}
 */

declare(strict_types=1);

const JSON_OUT_FLAGS = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE
    | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;

function send_json(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_OUT_FLAGS);
    exit;
}

function json_ok($data, int $status = 200): void
{
    send_json($status, ['ok' => true, 'data' => $data]);
}

function json_error(string $message, int $status = 400): void
{
    // htmlspecialchars: error text may contain user input, so escape it.
    send_json($status, ['ok' => false, 'error' => htmlspecialchars($message, ENT_QUOTES, 'UTF-8')]);
}

/** Reject any HTTP method not in $allowed with 405 + Allow header. */
function require_method(array $allowed): string
{
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, $allowed, true)) {
        header('Allow: ' . implode(', ', $allowed));
        json_error('Method not allowed', 405);
    }
    return $method;
}

/** Read and decode the JSON request body. Returns an array or sends 400. */
function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        json_error('Request body is empty', 400);
    }
    $data = json_decode($raw, true);
    if (json_last_error() !== JSON_ERROR_NONE || !is_array($data)) {
        json_error('Request body is not valid JSON', 400);
    }
    return $data;
}
