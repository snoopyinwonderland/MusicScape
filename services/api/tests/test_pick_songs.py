import numpy as np

from scripts.pick_showcase_songs import (
    by_composer,
    clean_title,
    composer_of,
    is_public,
    medoid,
    opening_steps,
    rank_key,
    slugify,
)


def test_only_composers_dead_by_1929_count_as_public() -> None:
    assert composer_of("Für Elise WoO 59 Ludwig van Beethoven").ko == "베토벤"
    assert is_public(composer_of("Canon in D / Johann Pachelbel"))
    # Uploaders mark these public domain; they are not, so they are named only to be refused.
    assert not is_public(composer_of("Waltz No.2 Dmitri Shostakovich"))
    assert not is_public(composer_of("Bolero / Maurice Ravel"))
    # Plain "Strauss" may be Richard (died 1949); Johann II is fine.
    assert not is_public(composer_of("Also sprach Zarathustra / Strauss"))
    assert is_public(composer_of("An der schönen blauen Donau / Johann Strauss II"))
    # Word boundaries: Offenbach is not Bach.
    assert composer_of("Barcarolle / Offenbach").ko == "오펜바흐"
    assert composer_of("Some hymn / J. Lincoln Hall") is None


def test_a_common_title_is_split_by_composer() -> None:
    bach, gounod = composer_of("Bach"), composer_of("Gounod")
    # "Ave Maria" by two composers: arrangers naming neither cannot be placed, so they drop.
    assert by_composer([1, 2, 3], [bach, gounod, None]) == {bach: [1], gounod: [2]}
    # One composer: the arranger's upload joins it.
    assert by_composer([1, 2], [bach, None]) == {bach: [1, 2]}


def test_well_arranged_pieces_rank_first_then_household_names() -> None:
    keys = {
        "many, minor composer": rank_key(5, 2, 0.9, "a"),
        "few, household name": rank_key(2, 1, 0.8, "b"),
        "few, polyphony": rank_key(2, 3, 0.99, "c"),
        "fewer, household name": rank_key(1, 1, 0.9, "d"),
    }
    assert sorted(keys, key=keys.__getitem__) == [
        "many, minor composer", "few, household name", "fewer, household name", "few, polyphony",
    ]


def test_the_same_tune_has_the_same_folded_opening() -> None:
    # Silent Night plain, in F; and in G with the dotted notes split into repeats.
    plain = [72, 74, 72, 69, 72, 74, 72, 69, 79, 76, 77, 72]
    split = [67, 69, 69, 67, 64, 67, 69, 67, 64, 74, 74, 71, 72, 72, 67]
    assert opening_steps(np.array(plain)) == opening_steps(np.array(split))
    assert opening_steps(np.array([60, 62, 64]), 8) == (2, 2)


def test_the_usual_version_is_the_one_most_like_the_others() -> None:
    tune = np.array([1.0, -1.0, 1.0, -1.0])
    variation = np.array([1.0, 1.0, -1.0, -1.0])
    vectors = np.stack([variation, tune, tune * 0.9 + variation * 0.1, tune])
    assert medoid(vectors, np.array([1.0, 0.5, 0.5, 0.9])) == 3  # tie on likeness → role
    assert medoid(vectors[:1], np.array([0.1])) == 0


def test_titles_and_ids_are_tidy() -> None:
    assert clean_title("Beethoven Ludwig van 5 6 Piano Sonata No.8") == "Piano Sonata No.8"
    assert clean_title("Symphony  No.5 Op.67") == "Symphony No.5 Op.67"
    taken = {"carmen"}
    assert slugify("Carmen", taken) == "carmen-2"
    assert slugify("Für Elise", taken) == "fur-elise"
