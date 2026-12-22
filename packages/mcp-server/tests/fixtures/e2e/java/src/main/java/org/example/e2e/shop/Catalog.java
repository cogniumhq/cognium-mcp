package org.example.e2e.shop;

import org.example.e2e.parsekit.Parser;

public class Catalog {
  private final Parser parser = new Parser();

  public Object load(String text) {
    return parser.parse(text);
  }
}
