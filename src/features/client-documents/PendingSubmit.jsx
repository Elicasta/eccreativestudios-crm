"use client";
import {useFormStatus} from "react-dom";
export default function PendingSubmit({children,disabled=false,className="",...props}){
 const {pending}=useFormStatus();
 return <button {...props} type="submit" disabled={disabled||pending} aria-busy={pending} className={className+" disabled:opacity-50 disabled:cursor-not-allowed"}>{pending?"Working…":children}</button>;
}
