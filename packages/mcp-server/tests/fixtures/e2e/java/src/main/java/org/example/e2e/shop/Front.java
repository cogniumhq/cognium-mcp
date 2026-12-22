package org.example.e2e.shop;

public class Front {
  private final Polite polite = new Polite();

  public String welcome(String who) {
    return polite.greet(who);
  }

  public String welcomeAny(Greeter g, String who) {
    return g.greet(who);
  }
}
