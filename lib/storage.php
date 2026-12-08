<?php
/**
 * lib/storage.php — the ONLY file that opens data/suggestions.json.
 *
 * read_all()       shared lock, read, decode
 * update_locked()  exclusive lock around the whole read-modify-write,
 *                  so two requests at the same moment can't overwrite each other.
 */

declare(strict_types=1);

const DATA_FILE = __DIR__ . '/../data/suggestions.json';
const CATEGORIES = ['lecture', 'lab', 'revision'];

class StorageException extends RuntimeException {}

/** Decode file contents; throws instead of returning bad data. */
function decode_store(string $raw): array
{
    if (trim($raw) === '') {
        // Empty file: start a fresh store.
        return ['version' => 1, 'updated_at' => gmdate('c'), 'suggestions' => []];
    }
    $store = json_decode($raw, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        throw new StorageException('Data file is corrupt: ' . json_last_error_msg());
    }
    if (!is_array($store) || !isset($store['suggestions']) || !is_array($store['suggestions'])) {
        throw new StorageException('Data file has an unexpected shape');
    }
    return $store;
}

/** Return every suggestion (read-only, shared lock). */
function read_all(): array
{
    $fh = @fopen(DATA_FILE, 'r');
    if ($fh === false) {
        throw new StorageException('Cannot open data file');
    }
    try {
        if (!flock($fh, LOCK_SH)) {
            throw new StorageException('Cannot lock data file');
        }
        $raw = stream_get_contents($fh);
        flock($fh, LOCK_UN);
    } finally {
        fclose($fh);
    }
    return decode_store($raw === false ? '' : $raw)['suggestions'];
}

/**
 * Run $mutator on the store while holding an exclusive lock.
 * $mutator receives the store array by reference and may return a value,
 * which update_locked() passes back to the caller.
 * If decoding fails, the file is NEVER overwritten.
 */
function update_locked(callable $mutator)
{
    $fh = @fopen(DATA_FILE, 'c+');           // create if missing, don't truncate
    if ($fh === false) {
        throw new StorageException('Cannot open data file');
    }
    try {
        if (!flock($fh, LOCK_EX)) {
            throw new StorageException('Cannot lock data file');
        }
        $raw = stream_get_contents($fh);
        $store = decode_store($raw === false ? '' : $raw);   // throws on corrupt JSON

        $result = $mutator($store);

        $store['updated_at'] = gmdate('c');
        $json = json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES
            | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        ftruncate($fh, 0);
        rewind($fh);
        if (fwrite($fh, $json . "\n") === false) {
            throw new StorageException('Cannot write data file');
        }
        fflush($fh);
        flock($fh, LOCK_UN);
        return $result;
    } finally {
        fclose($fh);
    }
}
