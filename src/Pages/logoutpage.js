import React, { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

function Logoutpage() {
    const navigate = useNavigate();

    useEffect(()=>{
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        navigate("/login");
},[navigate]);

return <p>Logging out </p>

}

export default Logoutpage
