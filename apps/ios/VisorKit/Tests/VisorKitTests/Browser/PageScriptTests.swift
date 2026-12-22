import Foundation
import JavaScriptCore
import Testing

@testable import VisorKit

struct PageScriptTests {
  private func reports(focus element: String) throws -> [PageReport] {
    let context = try #require(JSContext())

    context.evaluateScript(
      """
      var self = this, top = this, sent = [], listeners = {};
      const element = (localName, more = {}) => Object.setPrototypeOf(more, {
        localName, tabIndex: 0, scrollHeight: 0, clientHeight: 0, getAttribute: () => null, hasAttribute: () => false,
      });
      const body = element('body');
      const page = (activeElement) => ({ body, activeElement, documentElement: element('html') });
      var document = page(body);
      const setTimeout = (run) => run(), cancelAnimationFrame = () => {};
      const addEventListener = (name, heard) => { listeners[name] = heard; };
      self.\(PageScript.binding) = (text) => sent.push(text);
      \(PageScript.source)
      document.activeElement = \(element);
      listeners.focusin({});
      """)

    #expect(context.exception == nil, "\(context.exception?.toString() ?? "")")

    return try (context.objectForKeyedSubscript("sent").toArray() as? [String] ?? []).map {
      try JSONDecoder().decode(PageReport.self, from: Data($0.utf8))
    }
  }

  @Test(arguments: [
    "element('input', { type: 'text' })",
    "element('input', { type: 'date' })",
    "element('textarea')",
    "element('select')",
    "element('div', { isContentEditable: true })",
    "element('div', { getAttribute: () => 'textbox' })",
    "element('my-form', { shadowRoot: { activeElement: element('input', { type: 'email' }) } })",
    "element('iframe', { contentDocument: page(element('textarea')) })",
    "element('iframe', { get contentDocument() { throw new Error('cross origin') } })",
    "element('iframe', { contentDocument: null })",
    "element('my-closed-field')",
    "element('div', { tabIndex: -1 })",
  ]) func whatTakesTypingOrCantBeSeenIntoSaysSo(element: String) throws {
    #expect(try reports(focus: element).map(\.typing) == [false, true])
  }

  @Test(arguments: [
    "body",
    "element('a')",
    "element('button')",
    "element('input', { type: 'checkbox' })",
    "element('div', { tabIndex: -1, hasAttribute: () => true })",
    "element('my-form', { shadowRoot: { activeElement: element('button') } })",
    "element('iframe', { contentDocument: page(body) })",
  ]) func whatOnlyTakesPressesLeavesTheKeysToScroll(element: String) throws {
    #expect(try reports(focus: element).map(\.typing) == [false])
  }
}
