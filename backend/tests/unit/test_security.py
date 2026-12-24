from app.core.security import hash_password, verify_password


def test_hash_uses_argon2id_prefix() -> None:
    assert hash_password("s3nha-forte").startswith("$argon2id$")


def test_verify_accepts_correct_password() -> None:
    hashed = hash_password("s3nha-forte")

    assert verify_password("s3nha-forte", hashed) is True


def test_verify_rejects_wrong_password() -> None:
    hashed = hash_password("s3nha-forte")

    assert verify_password("outra-senha", hashed) is False


def test_hash_uses_random_salt() -> None:
    assert hash_password("s3nha-forte") != hash_password("s3nha-forte")
