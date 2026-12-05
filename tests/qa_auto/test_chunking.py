"""Offline tests for chunking.py: every chunk carries the path of headings above it (a person's name above
their role, "Contacts" above an office address, a document title above its first section).
No server or model needed."""
from chunking import file_to_chunks, split_markdown


def test_name_above_role_stays_in_the_heading():
    """'## Aleksandar Aleksandrich' + '### Head of Serbia Office' -> one chunk that names the person."""
    text = "\n# Leadership\n\n## Aleksandar Aleksandrich\n### Head of Serbia Office\n\nHe opened the office."
    assert split_markdown(text) == [("Leadership › Aleksandar Aleksandrich › Head of Serbia Office",
                                     "He opened the office.")]


def test_address_knows_it_is_a_contact():
    """An office chunk is only an address: its heading path says it is one of the company's contacts."""
    text = "\n# Contacts\n\n## Moldova Office\n\n33/1 Ismail Street, Chisinau\n\n## Serbia Office\n\nBelgrade"
    assert [h for h, _ in split_markdown(text)] == ["Contacts › Moldova Office", "Contacts › Serbia Office"]


def test_document_title_stays_with_the_first_section():
    """The title is the only place where development.md says 'Salesforce'."""
    text = "\n# Implementation of a Salesforce-based Platform\n\n## Background\n\nOur UK-based client..."
    heading, body = split_markdown(text)[0]
    assert "Salesforce" in heading and heading.endswith("Background")


def test_sections_keep_their_document_title():
    """A section under the document title carries the title too."""
    text = "\n# What We Do\n\nAllied Testing was founded in 2000.\n\n## Expertise\n\nQA Center of Excellence."
    assert [h for h, _ in split_markdown(text)] == ["What We Do", "What We Do › Expertise"]


def test_markdown_upload_uses_the_same_rule():
    """A .md file uploaded in the UI is split exactly like the knowledge/ folder."""
    data = "# Leadership\n\n## Stas Milev\n### Lead Engineering Manager\n\nStas is accountable.".encode()
    assert file_to_chunks("leadership.md", data)[0][0] == "Leadership › Stas Milev › Lead Engineering Manager"
