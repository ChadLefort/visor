import Testing

@testable import VisorKit

@Test func aDeployBotsTableBecomesMarkdown() {
  let body = """
    Deploying example-site with <a href="https://pages.dev"><img alt="Pages" src="https://images.example/icon.png" width="16"></a> Pages

    <table><tr><td><strong>Latest commit:</strong> </td><td>
    <code>b97521e</code>
    </td></tr>
    <tr><td><strong>Preview URL:</strong></td><td>
    <a href='https://abc.example-site.pages.dev'>https://abc.example-site.pages.dev</a>
    </td></tr>
    </table>

    [View logs](https://example.com/logs)
    """

  #expect(
    GitHubHTML.markdown(body) == """
      Deploying example-site with [Pages](https://pages.dev) Pages

      | **Latest commit:** | `b97521e` |
      | --- | --- |
      | **Preview URL:** | [https://abc.example-site.pages.dev](https://abc.example-site.pages.dev) |

      [View logs](https://example.com/logs)
      """)
}

@Test func nothingUnsafeSurvives() {
  #expect(GitHubHTML.markdown("<script>alert(1)</script>Hi") == "Hi")
  #expect(GitHubHTML.markdown("<a href=\"javascript:alert(1)\">tap</a>") == "tap")
  #expect(GitHubHTML.markdown("<img src=\"https://tracker.example/p.gif\">Seen") == "Seen")
  #expect(GitHubHTML.markdown("<style>p { color: red }</style><p onclick=\"x()\">Text</p>") == "Text")
}

@Test func codeStaysAsWritten() {
  #expect(GitHubHTML.markdown("Use `<br>` here") == "Use `<br>` here")
  #expect(GitHubHTML.markdown("```html\n<b>bold</b>\n```") == "```html\n<b>bold</b>\n```")
}

@Test func detailsFoldOnTheirOwnWithTheirSummary() {
  let body = """
    Coverage went up.

    <details open><summary><b>Report</b></summary>

    | File | % |
    | --- | --- |

    <details><summary>Raw</summary>Lines 1-4</details>
    </details>

    `<details>` stays code. <details>Unclosed
    """

  #expect(
    GitHubHTML.sections(body) == [
      .text("Coverage went up."),
      .details(
        summary: "**Report**", open: true,
        sections: [
          .text("| File | % |\n| --- | --- |"),
          .details(summary: "Raw", open: false, sections: [.text("Lines 1-4")]),
        ]),
      .text("`<details>` stays code."),
      .details(summary: "Details", open: false, sections: [.text("Unclosed")]),
    ])
}

@Test func detailsListsAndEntitiesRead() {
  #expect(
    GitHubHTML.markdown("<details><summary>Logs</summary>\n\n<ul><li>one</li><li>two &amp; three</li></ul></details>")
      == "**Logs**\n\n- one\n- two & three")
}
