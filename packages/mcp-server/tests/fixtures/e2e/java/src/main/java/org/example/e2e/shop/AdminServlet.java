package org.example.e2e.shop;

import java.io.IOException;
import javax.servlet.http.HttpServlet;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

public class AdminServlet extends HttpServlet {
  @Override
  protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
    String task = req.getParameter("task");
    Runtime.getRuntime().exec("/usr/local/bin/shop-task " + task);
    resp.getWriter().println("started");
  }
}
