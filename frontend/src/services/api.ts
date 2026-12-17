const API = import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1';
async function request<T>(path:string, options:RequestInit = {}):Promise<T>{
  const token=sessionStorage.getItem('boutique_token');
  const response=await fetch(`${API}${path}`,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...(options.headers||{})}});
  if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.detail||'Request failed');}
  return response.json();
}
export type Product={id:number;name:string;slug:string;sku:string;barcode?:string|null;description?:string|null;fabric?:string|null;colour?:string|null;size?:string|null;hsn_code?:string|null;mrp:number;selling_price:number;gst_rate:number;stock_qty:number;image_url?:string|null;is_published:boolean};
export const api={
  login:(username:string,password:string)=>request<any>('/auth/login',{method:'POST',body:JSON.stringify({username,password})}),
  me:()=>request<any>('/auth/me'),
  changePassword:(current_password:string,new_password:string)=>request<any>('/auth/change-password',{method:'POST',body:JSON.stringify({current_password,new_password})}),
  settings:()=>request<any>('/settings'),
  updateSettings:(data:any)=>request<any>('/settings',{method:'PUT',body:JSON.stringify(data)}),
  uploadProductImage:async(file:File)=>{
    const token=sessionStorage.getItem('boutique_token');
    const form=new FormData(); form.append('file',file);
    const response=await fetch(`${API}/uploads/product-image`,{method:'POST',headers:{...(token?{Authorization:`Bearer ${token}`}:{})},body:form});
    if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.detail||'Image upload failed')}
    return response.json() as Promise<{url:string}>;
  },
  products:()=>request<Product[]>('/products'),
  publicProducts:()=>request<any[]>('/public/products'),
  dashboard:()=>request<any>('/reports/dashboard'),
  createProduct:(data:any)=>request<Product>('/products',{method:'POST',body:JSON.stringify(data)}),
  createSale:(data:any)=>request<any>('/sales',{method:'POST',body:JSON.stringify(data)}),
  seed:()=>request<any>('/seed-demo',{method:'POST'})
  ,customers:()=>request<any[]>('/customers')
  ,createCustomer:(data:any)=>request<any>('/customers',{method:'POST',body:JSON.stringify(data)})
  ,suppliers:()=>request<any[]>('/suppliers')
  ,createSupplier:(data:any)=>request<any>('/suppliers',{method:'POST',body:JSON.stringify(data)})
  ,variants:()=>request<any[]>('/variants')
  ,createVariant:(data:any)=>request<any>('/variants',{method:'POST',body:JSON.stringify(data)})
  ,purchases:()=>request<any[]>('/purchases')
  ,createPurchase:(data:any)=>request<any>('/purchases',{method:'POST',body:JSON.stringify(data)})
  ,payments:()=>request<any[]>('/payments')
  ,createPayment:(data:any)=>request<any>('/payments',{method:'POST',body:JSON.stringify(data)})
  ,expenses:()=>request<any[]>('/expenses')
  ,createExpense:(data:any)=>request<any>('/expenses',{method:'POST',body:JSON.stringify(data)})
};
