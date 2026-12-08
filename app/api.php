<?php
/*
 * The backend. The pages call it with fetch() and it always answers in JSON.
 *
 *   GET    api.php          list all items
 *   POST   api.php          add an item (JSON body: name, details)
 *   DELETE api.php?id=1     delete item 1
 *
 * Status codes: 200 OK, 201 created, 404 not found, 405 wrong method,
 * 422 invalid input, 500 server problem.
 */

// ----- 1. Find the data file -----

// Where data is saved. The host sets DATA_FILE; on your laptop it is data/data.json.
// The data folder is outside app/, so browsers cannot download it.
$file = getenv('DATA_FILE') ?: __DIR__ . '/../data/data.json';
if (!file_exists($file)) {
    copy(__DIR__ . '/../data/data.json', $file); // first run on the host
}

// ----- 2. Helpers -----

// Send a JSON answer with a status code, then stop the script.
function reply($data, $status = 200)
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($data);
    exit;
}

// ----- 3. Read the current items -----

// What the browser wants to do: GET, POST or DELETE.
$method = $_SERVER['REQUEST_METHOD'];

// Open and lock the file, so two people cannot overwrite each other.
// 'r+' means read and write an existing file.
$handle = fopen($file, 'r+');
if (!$handle) {
    reply(['error' => 'Cannot open the data file'], 500);
}
// Other requests wait here. The lock is released when the script ends.
flock($handle, LOCK_EX);
// Turn the JSON text into a PHP array (an empty array if the file is empty).
$items = json_decode(stream_get_contents($handle), true) ?: [];

// Replace the file's contents with the new list.
function save($handle, $items)
{
    // Empty the file, go back to the start, then write.
    // array_values() renumbers the list so it stays a JSON array after a delete.
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode(array_values($items), JSON_PRETTY_PRINT));
}

// ----- 4. Handle the request -----

// GET: send back the whole list.
if ($method === 'GET') {
    reply($items);
}

// POST: add a new item.
if ($method === 'POST') {
    // The browser sends JSON in the request body.
    $input = json_decode(file_get_contents('php://input'), true);

    // CHANGE: check and store your own fields here.
    // Never trust input: set a default, convert the type and trim spaces.
    $name    = trim((string) ($input['name'] ?? ''));
    $details = trim((string) ($input['details'] ?? ''));
    if ($name === '') {
        reply(['error' => 'Name is required'], 422);
    }

    // The new id is one more than the largest id in use.
    $ids  = array_column($items, 'id');
    $item = ['id' => $ids ? max($ids) + 1 : 1, 'name' => $name, 'details' => $details];
    $items[] = $item;
    save($handle, $items);
    reply($item, 201);
}

// DELETE: remove the item whose id is in the address.
if ($method === 'DELETE') {
    $id   = (int) ($_GET['id'] ?? 0);
    // Keep every item except that one.
    $left = array_filter($items, fn($item) => $item['id'] !== $id);
    if (count($left) === count($items)) {
        reply(['error' => 'Item not found'], 404);
    }
    save($handle, $left);
    reply(['deleted' => $id]);
}

// Anything else (PUT, PATCH, ...) is not supported.
reply(['error' => 'Method not allowed'], 405);
