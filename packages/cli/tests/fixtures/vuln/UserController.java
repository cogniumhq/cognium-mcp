import javax.servlet.http.*;
import java.sql.*;

public class UserController extends HttpServlet {
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws Exception {
        String id = req.getParameter("id");
        Connection conn = DriverManager.getConnection("jdbc:h2:mem:app");
        Statement st = conn.createStatement();
        st.executeQuery("SELECT * FROM users WHERE id = '" + id + "'");
    }
}
